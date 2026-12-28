// Connects T3 Code's Usage → Limits page to BloodBar's quota feed.
// Run with node --experimental-import-meta-resolve tools/t3-connect.mjs [--check|--off].
// Needs a T3 Code source checkout for its schema and WebSocket client: $CAPTAINS_DIR, or ~/t3code-captains.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const home = homedir();
const base = pathToFileURL(join(process.env.CAPTAINS_DIR || join(home, "t3code-captains"), "apps/server/package.json"));
const fromT3 = (name) => import(import.meta.resolve(name, base));
// Newer checkouts export each file, older ones only the whole.
const t3 = Object.assign({}, ...(await Promise.all(["environment", "rpc", "providerUsageLimits"].map((f) => fromT3("@t3tools/contracts/" + f))).catch(async () => [await fromT3("@t3tools/contracts")])));
const NodeWS = await fromT3("@effect/platform-node/NodeWS");
const Effect = await fromT3("effect/Effect");
const Layer = await fromT3("effect/Layer");
const Schema = await fromT3("effect/Schema");
const Socket = await fromT3("effect/socket/Socket");
const { RpcClient, RpcSerialization } = await fromT3("effect/rpc");

const bloodbar = process.env.BLOODBAR || "/Applications/BloodBar.app/Contents/MacOS/BloodBar";
const url = "http://127.0.0.1:59744/limits";
// The Captains frontend finds the feed by this name, whichever app is behind it.
const id = "http-codexbar";
const t3Home = join(home, ".t3");
const cli = join(t3Home, "bin/t3");
let stage = "checking the local T3 connection";

const run = (file, args, input) => execFileSync(file, args, { input, encoding: "utf8", stdio: "pipe", timeout: 15000 });

/** Reads T3's sources, or changes them when given a function of the current ones. */
async function sources(change) {
  const runtime = JSON.parse(readFileSync(join(t3Home, "userdata/server-runtime.json"), "utf8"));
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(runtime.origin)) throw new Error("Expected local T3");
  const ws = new URL("/ws", runtime.origin);
  ws.protocol = "ws:";
  ws.searchParams.set(t3.ORCHESTRATION_PROTOCOL_QUERY_PARAM, String(t3.ORCHESTRATION_PROTOCOL_VERSION));
  ws.searchParams.set(t3.CLIENT_CAPABILITIES_QUERY_PARAM, t3.HTTP_USAGE_LIMIT_SOURCES_CAPABILITY);
  const session = JSON.parse(run(cli, ["auth", "session", "issue", "--base-dir", t3Home, "--label", "BloodBar setup", "--ttl", "1m",
    "--scope", "orchestration:read", ...(change ? ["--scope", "providers:manage"] : []), "--json"]));
  try {
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(Socket.layerWebSocket(ws.toString(), { headers: { authorization: "Bearer " + session.token } })
        .pipe(Layer.provide(NodeWS.layerWebSocketConstructor))),
      Layer.provide(RpcSerialization.layerJson),
    );
    return await Effect.runPromise(Effect.gen(function* () {
      const client = yield* RpcClient.make(t3.WsRpcGroup);
      const read = () => client[t3.WS_METHODS.serverGetSettings]({});
      const before = (yield* read()).usageLimitSources;
      if (!change) return before;
      yield* client[t3.WS_METHODS.serverUpdateSettings]({ patch: { usageLimitSources: change(before) } });
      return (yield* read()).usageLimitSources;
    }).pipe(Effect.scoped, Effect.provide(protocol), Effect.timeout("15 seconds")));
  } finally {
    run(cli, ["auth", "session", "revoke", "--base-dir", t3Home, session.sessionId]);
  }
}
const show = (all) => {
  const list = Object.entries(all).filter(([, s]) => s.kind === "http");
  console.log(list.length ? list.map(([name, s]) => `${name}: ${s.label}, ${s.url}, ${s.enabled ? "on" : "off"}`).join("\n") : "T3 Code has no HTTP quota source.");
};

async function main() {
  const now = await sources();
  if (process.argv.includes("--check")) return show(now);
  if (process.argv.includes("--off")) {
    stage = "turning the source off";
    if (now[id]?.url === url) show(await sources((all) => ({ [id]: { ...all[id], enabled: false } })));
    run(bloodbar, ["feed", "off"]);
    return;
  }
  stage = "turning on BloodBar's feed";
  const key = randomBytes(32).toString("base64url");
  run(bloodbar, ["feed", "set"], key);
  stage = "reading BloodBar's feed; the menu bar app must be running";
  let data;
  for (let attempt = 0; attempt < 45 && !data; attempt++) {
    await wait(1000);
    const answer = await fetch(url, { headers: { authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(4000) }).catch(() => null);
    if (answer?.ok) data = Schema.decodeUnknownSync(t3.HttpQuotaResponse)(await answer.json());
  }
  if (!data) throw new Error("No feed");
  console.log(`Checked ${data.accounts.length} rows against T3 Code's schema; ${data.accounts.filter((a) => a.windows.length).length} have quotas.`);
  stage = "changing the source in T3 Code";
  show(await sources(() => ({ [id]: { kind: "http", label: "BloodBar", enabled: true, url, managementKey: key } })));
}

main().catch((error) => {
  // RPC and CLI errors can contain raw payloads.
  console.error("Stopped while", stage + ".", error?._tag ?? error?.name ?? "");
  process.exitCode = 1;
});
