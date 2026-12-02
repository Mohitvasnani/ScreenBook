import { expect, test } from "@playwright/test";

// The one journey a recruiter would try: sign in, book a seat, find the booking, with a wait in
// the middle. The access token is a 15 minute JWT, and the app should notice a 401, refresh from
// the httpOnly cookie and carry on, which only happens when someone sits on a page. Run the API
// with SCREENBOOK_JWT_ACCESS_TTL_MINUTES=1 and leave E2E_TOKEN_WAIT_MS at its 70 second default.
// With the 15 minute default the final refresh assertion fails on purpose. Needs the stack
// running (Next in live mode on E2E_BASE_URL, the API behind it) and screenings ahead of now.

const TOKEN_WAIT_MS = Number(process.env.E2E_TOKEN_WAIT_MS ?? 70_000);

type Cinema = { id: number };
type Showtime = { id: number; seatsAvailable: number };

test("an expired access token is refreshed and the booking still goes through", async ({
  page,
  request,
}) => {
  test.setTimeout(TOKEN_WAIT_MS + 120_000);

  // A fresh account per run, so My bookings can only show this run's booking. The request fixture
  // has its own cookie jar, so the browser signs in through the form, which is the half under
  // test.
  const email = `e2e-${Date.now()}@example.com`;
  const password = "e2e-password-1234";

  const signup = await request.post("/api/auth/signup", {
    data: { email, password, displayName: "E2E Tester" },
  });
  expect(signup.ok(), "signup failed, so nothing below means anything").toBeTruthy();

  // Counts successful refreshes the browser makes, to prove the wait did something.
  let refreshes = 0;
  page.on("response", (response) => {
    if (response.url().endsWith("/api/auth/refresh") && response.ok()) refreshes += 1;
  });

  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);

  // Let the access token die. Nothing is clicked, so the next request finds out.
  await page.waitForTimeout(TOKEN_WAIT_MS);

  // Any screening with a free seat, found through the API: the map is not under test and needs a
  // MapTiler key CI will not have.
  const showtimeId = await findShowtimeWithFreeSeat(request);

  await page.goto(`/showtimes/${showtimeId}`);

  // aria-label ends in the seat's state, and available is the only clickable one.
  const seat = page.getByRole("button", { name: /available$/ }).first();
  await expect(seat).toBeVisible();
  await seat.click();

  await page.getByRole("button", { name: /^Hold .* for 5 minutes$/ }).click();
  await page.waitForURL(/\/hold\//);

  await page.getByRole("button", { name: /^Confirm booking/ }).click();
  await page.waitForURL(/\/bookings\/[^/]+$/);

  const reference = new URL(page.url()).pathname.split("/").pop();
  expect(reference).toBeTruthy();

  await page.goto("/account/bookings");
  await expect(page.locator(`a[href="/bookings/${reference}"]`)).toBeVisible();

  expect(
    refreshes,
    "the token never expired, so the refresh path was not exercised",
  ).toBeGreaterThan(0);
});

// The first cinema in India with a seat left. India because its seed data is older and fuller.
async function findShowtimeWithFreeSeat(
  request: import("@playwright/test").APIRequestContext,
): Promise<number> {
  const cinemas: Cinema[] = await (await request.get("/api/cinemas?country=IN")).json();

  for (const cinema of cinemas.slice(0, 25)) {
    const showtimes: Showtime[] = await (
      await request.get(`/api/showtimes?cinemaId=${cinema.id}`)
    ).json();
    const open = showtimes.find((showtime) => showtime.seatsAvailable > 0);
    if (open) return open.id;
  }
  throw new Error("No screening with a free seat in the first 25 Indian cinemas.");
}
