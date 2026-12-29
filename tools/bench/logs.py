"""Writes invented Codex and Claude Code session logs: python3 -I tools/bench/logs.py HOME [FILES]"""
import datetime, json, os, random, sys

home, files = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 300
pick = random.Random(7)
now = datetime.datetime.now(datetime.timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
# Most of a real log is conversation, not usage.
talk = " ".join(pick.choice(["quota", "drop", "menu", "blood", "bar", "reset", "week", "token"]) for _ in range(900))

def stamp(t): return t.strftime("%Y-%m-%dT%H:%M:%S.000Z")
def put(path, lines):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f: f.writelines(json.dumps(x, separators=(",", ":")) + "\n" for x in lines)

for n in range(files):
    at = now - datetime.timedelta(days=1 + n % 25) + datetime.timedelta(hours=14, seconds=n)
    ident = f"00000000-0000-4000-8000-{n:012d}"
    total = [0, 0, 0, 0]
    codex = [{"timestamp": stamp(at), "type": "session_meta", "payload": {"id": ident, "timestamp": stamp(at)}},
             {"timestamp": stamp(at), "type": "turn_context", "payload": {"turn_id": "t1", "model": "gpt-5.5"}}]
    claude = []
    for k in range(100):
        t = stamp(at + datetime.timedelta(seconds=20 * k))
        last = [pick.randint(1000, 60000), 0, pick.randint(50, 3000), 0]
        last[1] = last[0] // 2
        total = [a + b for a, b in zip(total, last)]
        names = ["input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"]
        codex.append({"timestamp": t, "type": "response_item", "payload": {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": talk}]}})
        codex.append({"timestamp": t, "type": "event_msg", "payload": {"type": "token_count", "info": {
            "total_token_usage": dict(zip(names, total)), "last_token_usage": dict(zip(names, last))}}})
        claude.append({"sessionId": ident, "type": "user", "timestamp": t, "message": {"role": "user", "content": talk}})
        claude.append({"sessionId": ident, "type": "assistant", "timestamp": t, "requestId": f"q{n}-{k}", "message": {
            "model": "claude-haiku-4-5", "id": f"m{n}-{k}", "role": "assistant", "content": [{"type": "text", "text": "ok"}],
            "usage": {"input_tokens": last[0] // 10, "cache_read_input_tokens": last[0], "cache_creation_input_tokens": 0, "output_tokens": last[2]}}})
    put(f"{home}/.codex/sessions/{at:%Y/%m/%d}/rollout-{at:%Y-%m-%dT%H-%M-%S}-{ident}.jsonl", codex)
    put(f"{home}/.claude/projects/p{n % 10}/{ident}.jsonl", claude)
