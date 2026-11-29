import { defineConfig } from "@playwright/test";

/* One browser test, against a real stack: Next in live mode in front of the
   Spring API and Postgres. There is no webServer block on purpose. Starting
   the stack is the part that varies (a local run, a deployed preview), and a
   config that guessed would start the wrong thing quietly.

   The default is the local dev port. Point it elsewhere with E2E_BASE_URL.

   One worker and no retries. The test books a seat, and a retry after a
   failure half way through would book a second one and hide the first
   failure. */
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
});
