// Writes invented logs of Codex and Claude Code into a home folder, for the hidden spending window: node tools/session_logs.mjs FOLDER [MB]
// MB makes each log that much longer, to try a long scan.
import { mkdirSync, writeFileSync, utimesSync } from "node:fs";
const home = process.argv[2], filler = +(process.argv[3] ?? 0);
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const DAY = 864e5, now = Date.now();
for (let i = 88; i >= 0; i--) {
  if (rnd() < 0.18) continue;
  const at = new Date(now - i * DAY - 36e5), iso = (m) => new Date(at.getTime() + m * 6e4).toISOString(), d = at.toLocaleDateString("sv").split("-");
  const busy = ([0, 6].includes(at.getDay()) ? 0.3 : 1) * (0.4 + (88 - i) / 88) * (0.4 + rnd());
  for (const [who, models] of [["codex", ["gpt-5.5", "gpt-5.5-mini"]], ["claude", ["claude-opus-4-6", "claude-sonnet-4-6", ...(i % 17 === 3 ? ["claude-unheard-of-9"] : [])]]]) {
    const id = `0000${who.length}${String(i).padStart(3, "0")}-0000-4000-8000-000000000000`, lines = [];
    if (who === "codex") {
      let t = [0, 0, 0, 0]; const u = (n) => ({ input_tokens: n[0], cached_input_tokens: n[1], output_tokens: n[2], reasoning_output_tokens: n[3], total_tokens: n[0] + n[2] });
      lines.push({ timestamp: iso(0), type: "session_meta", payload: { id, timestamp: iso(0), cwd: "/tmp/project" } });
      models.forEach((model, k) => { for (let r = 0; r < 6; r++) {
        lines.push({ timestamp: iso(k * 20 + r), type: "turn_context", payload: { turn_id: `t${k}${r}`, model } });
        const l = [Math.round(9e5 * busy / (k * 3 + 1)), Math.round(7e5 * busy / (k * 3 + 1)), Math.round(9e3 * busy), 500]; t = t.map((v, j) => v + l[j]);
        lines.push({ timestamp: iso(k * 20 + r + 0.5), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: u(t), last_token_usage: u(l) } } });
      } });
    } else models.forEach((model, k) => { for (let r = 0; r < 5; r++) lines.push({ type: "assistant", timestamp: iso(k * 9 + r), sessionId: id, cwd: "/tmp/project", requestId: `req_${i}_${k}_${r}`,
      message: { id: `msg_${i}_${k}_${r}`, model, role: "assistant", stop_reason: "end_turn", usage: { input_tokens: Math.round(2e4 * busy), cache_read_input_tokens: Math.round(2e6 * busy / (k + 1)), cache_creation_input_tokens: Math.round(9e4 * busy), output_tokens: Math.round(1.1e4 * busy / (k + 1)) } } }); });
    let text = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
    if (filler) text += (JSON.stringify({ timestamp: iso(1), type: "response_item", payload: { type: "message", text: "x".repeat(1e6) } }) + "\n").repeat(filler);
    const dir = who === "codex" ? `${home}/.codex/sessions/${d.join("/")}` : `${home}/.claude/projects/-tmp-project`;
    mkdirSync(dir, { recursive: true });
    const f = who === "codex" ? `${dir}/rollout-${d.join("-")}T10-00-00-${id}.jsonl` : `${dir}/${id}.jsonl`;
    writeFileSync(f, text); utimesSync(f, new Date(at.getTime() + 36e5), new Date(at.getTime() + 36e5));
  }
}
