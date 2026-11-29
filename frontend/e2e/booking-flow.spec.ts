import { expect, test } from "@playwright/test";

/* The one journey a recruiter would try: sign in, book a seat, find the
   booking. The twist is the wait in the middle.

   The access token is a 15 minute JWT by default, and the app is meant to
   notice a 401, refresh quietly from the httpOnly cookie and carry on. That
   path is the easiest thing to break without a unit test noticing, because it
   only happens when a person sits on a page for a while. So this test sits on
   the page for a while.

   To make that affordable, run the API with a one minute token:

     SCREENBOOK_JWT_ACCESS_TTL_MINUTES=1

   and leave E2E_TOKEN_WAIT_MS at its default of 70 seconds. If the API keeps
   its 15 minute default the test still passes, but the final assertion on the
   refresh fails, which is the point: a pass that never exercised a refresh is
   not worth having.

   It needs the stack running and a seeded database: Next in live mode on
   E2E_BASE_URL, the API behind it, and some screenings ahead of now. */

const TOKEN_WAIT_MS = Number(process.env.E2E_TOKEN_WAIT_MS ?? 70_000);

type Cinema = { id: number };
type Showtime = { id: number; seatsAvailable: number };

test("an expired access token is refreshed and the booking still goes through", async ({
  page,
  request,
}) => {
  test.setTimeout(TOKEN_WAIT_MS + 120_000);

  /* A fresh account per run, so the "My bookings" assertion can only be
     satisfied by the booking made here. The request fixture has its own cookie
     jar, so signing up with it does not sign the browser in: the browser has to
     do that through the form, which is the half under test. */
  const email = `e2e-${Date.now()}@example.com`;
  const password = "e2e-password-1234";

  const signup = await request.post("/api/auth/signup", {
    data: { email, password, displayName: "E2E Tester" },
  });
  expect(signup.ok(), "signup failed, so nothing below means anything").toBeTruthy();

  /* Counts successful refreshes the browser makes, to prove at the end that the
     wait did something. */
  let refreshes = 0;
  page.on("response", (response) => {
    if (response.url().endsWith("/api/auth/refresh") && response.ok()) refreshes += 1;
  });

  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);

  /* Let the access token die. Nothing is clicked, so the next request the app
     makes is the one that finds out. */
  await page.waitForTimeout(TOKEN_WAIT_MS);

  /* Any screening with a free seat will do, found through the API rather than by
     clicking through the map: the map is not what this test is about, and it
     needs a MapTiler key that CI will not have. */
  const showtimeId = await findShowtimeWithFreeSeat(request);

  await page.goto(`/showtimes/${showtimeId}`);

  /* aria-label ends in the seat's state, and "available" is the only state that
     can be clicked. */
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

/* The first cinema in India with a screening that has a seat left. India
   because its seed data is the older and fuller of the two, and the first few
   cinemas are always the ones the seeder reached. */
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
