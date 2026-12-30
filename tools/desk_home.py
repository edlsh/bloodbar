# Writes an invented settings folder: make_home.py FOLDER
import json, os, sys, time
f = sys.argv[1]; os.makedirs(f, exist_ok=True); now = time.time() * 1000
def lim(p, m, r): return {"usedPercent": p, "windowMinutes": m, "resetsAt": now + r * 60000}
json.dump({"providers": ["codex", "claude", "cursor", "bedrock", "moonshot", "azureopenai", "gemini", "openrouter"],
  "refreshSeconds": 300, "values": {"bedrock/AWS_REGION": "eu-west-1"}}, open(f"{f}/config.json", "w"))
R = [
 {"provider": "codex", "at": now - 90e3, "usage": {"primary": lim(38, 300, 131), "secondary": lim(61.4, 10080, 4210), "identity": {"email": "ada@example.com", "loginMethod": "Pro"}}},
 {"provider": "claude", "at": now - 45 * 60e3, "usage": {"primary": lim(92, 300, 20), "secondary": lim(17, 10080, 7000)}},
 {"provider": "cursor", "at": now - 30e3, "kind": "authentication-expired", "error": "Cursor signed this session out. Sign in at cursor.com in your browser, then check again."},
 {"provider": "bedrock", "at": now - 200e3, "usage": {"cost": {"used": 1284.5, "currency": "USD", "period": "This month"}}},
 {"provider": "gemini", "at": now - 10e3, "kind": "transport", "error": "the request timed out"},
]
# What the last check of this one did, for "Details of this check".
R[0]["details"] = {"at": R[0]["at"], "end": "fine", "steps": [
 {"step": "request", "host": "chatgpt.com", "status": 200, "end": "fine", "ms": 388}, {"step": "source", "name": "codex", "end": "fine", "ms": 420},
 {"step": "uses", "name": "codex", "folder": "/opt/homebrew/bin", "found": True}, {"step": "folder", "name": "/opt/homebrew/bin"}, {"step": "folder", "name": "~/.local/bin"}]}
json.dump(R, open(f"{f}/reports.json", "w"))
