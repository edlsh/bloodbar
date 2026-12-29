// Answers both apps with the recorded replies of tools/compare/cases: http://127.0.0.1:PORT/PROVIDER/...
// Usage: bun tools/bench/serve.mjs PORT DELAY_MS
import { readdirSync } from "node:fs";
const [port, delay] = process.argv.slice(2).map(Number);
const folder = new URL("../compare/cases/", import.meta.url).pathname;
const replies = {};
for (const file of readdirSync(folder)) {
  if (!file.endsWith(".mjs")) continue;
  for (const [id, provider] of Object.entries((await import(folder + file)).default ?? {})) {
    try {
      const cases = typeof provider.cases === "function" ? provider.cases(Date.now()) : provider.cases;
      replies[id] = cases[0].replies;
    } catch {}
  }
}
let times = [];
Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url);
    // Milliseconds of each request and its answer since the last time someone asked here.
    if (url.pathname === "/times") { const old = times; times = []; return Response.json(old); }
    const [, id] = url.pathname.split("/");
    const came = Date.now();
    await Bun.sleep(delay || 0);
    times.push([came, Date.now(), id]);
    const hit = (replies[id] ?? []).find((r) => (url.pathname + url.search).includes(r.matches));
    if (process.env.SHOW) console.error(hit ? "200" : "404", url.pathname + url.search);
    if (!hit) return new Response("{}", { status: 404 });
    return new Response(hit.body ?? JSON.stringify(hit.data), { status: hit.status ?? 200, headers: { "content-type": "application/json" } });
  },
});
console.log("ready");
