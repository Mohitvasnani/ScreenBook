// NEXT_PUBLIC_ values are substituted at build time, so these are constants in the bundle, not
// runtime lookups.

   export type ApiMode = "mock" | "live";

   export const API_MODE: ApiMode =
     process.env.NEXT_PUBLIC_API_MODE === "live" ? "live" : "mock";
   
   // Empty, so every request is relative and same-origin. In mock mode the service worker sees
   // them first; in live mode the Next.js rewrite forwards /api/* to Spring, which makes the
   // session cookie first-party.
   export const API_BASE_URL = "";
   
   export const IS_MOCK = API_MODE === "mock";
   
   // Auth is live-mode only, by decision. MSW cannot reproduce httpOnly cookies, CSRF tokens or
   // refresh rotation, so a mock would be a different mechanism wearing the same UI. The DEMO
   // badge says which mode is on.
   export const AUTH_ENABLED = !IS_MOCK;
   
   // Mirrors the server value in docs/api-contract.md.
   export const HOLD_TTL_SECONDS = 300;
   export const MAX_SEATS_GUEST = 5;
   export const MAX_SEATS_MEMBER = 10;