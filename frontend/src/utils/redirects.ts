// Where a successful sign-in lands. Shared by both auth screens and the route guards.

// A path on this site, or / if the given one is not. ?next= comes from the URL, so anyone who can
// put a link in front of someone chooses where their login lands. A leading slash is not enough:
// browsers read //evil.com and /\evil.com as absolute URLs.
export function safeNext(raw: string | null): string {
    if (!raw) return "/";
    if (!raw.startsWith("/")) return "/";
    if (raw.startsWith("//") || raw.startsWith("/\\")) return "/";
    return raw;
  }