import { defineConfig } from "@playwright/test";

// One browser test against a real stack. No webServer block on purpose: starting the stack
// varies, and a config that guessed would start the wrong thing. The default is the local dev
// port; override with E2E_BASE_URL. One worker, no retries: a retry after a half-way failure
// would book a second seat and hide the first failure.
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
