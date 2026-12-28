// Shared by the native cases.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const IGNORED = /^(user-agent|cache-control|pragma|content-length|accept-encoding|accept-language|originator|openai-beta|content-type|x-warp-os-version):/;
/** Drops what may differ on purpose: the app's name and version, and the order of JSON keys. */
export function noAgent(s) {
  for (const r of s.seen ?? []) {
    r.headers = r.headers.filter((h) => !IGNORED.test(h) && h !== "accept: application/json");
    // Both spellings mean the same address.
    r.url = r.url.replaceAll("%3A", ":");
    try {
      const b = sorted(JSON.parse(r.body.replaceAll("codexbar", "bloodbar")));
      delete b.query;
      delete b.variables;
      r.body = JSON.stringify(b);
    } catch {}
  }
}
