# Local sessions and hooks

```sh
bloodbar sessions
bloodbar sessions --json
bloodbar sessions --json-v2 --pretty
bloodbar sessions focus ID
```

Lists your live Codex, Claude Code, Pi and OMP agents, in terminals, desktop apps and editors. Legacy JSON lists Codex and Claude; v2 adds Pi and OMP (provider `pi`, dialect `pi` or `omp`). IDs include the PID and start time. Focus looks up the ID again and activates an enclosing Mac app, not a specific terminal tab. Projects come from working directories. JSON can contain full paths: keep it private. No process environments are read. This is local discovery, not a remote SSH scanner. Launchers that disguise their executable may not be recognised.

`source` is `cli`, `desktopApp` or `ide`. Codex runs the sessions of its app and of editors in one process, so BloodBar lists the logs that this process has open and that changed in the last 30 minutes. `pid` is then the shared process.

`state` is `active` for an agent that works and `idle` for one that waits:

- Claude Code says so itself in `sessions/PID.json` in its folder. BloodBar uses that file when it is there and its start time shows that this process wrote it.
- Otherwise an agent works if its log changed in the last two minutes. A long command without output can look like waiting.
- With several agents of one kind in one folder, BloodBar does not guess whose log is whose. An agent that does not say itself what it does then has `state` `active` and no `lastActivityAt`, and the menu and the table say `running`. The same goes for Codex terminals that let one shared process do the work; its sessions in that folder are then not listed apart from the terminals.

BloodBar reads the times of the logs, Claude Code's status files, and the opening line of a Codex log for its folder and origin. It does not read what was said, and it stores nothing from these files.

To see the agents in the menu, turn on **Settings › Menu Bar & Menu › Show running agents**. It starts switched off, and BloodBar then never looks for agents by itself. While it is on, BloodBar looks every 30 seconds. A click on an agent brings its app to the front.

## Hooks

No program runs by default. Create `hooks.json` beside `config.json` (usually in `~/.config/bloodbar`). Choose only trusted executables: they run as you, not in a sandbox. Never put credentials in arguments.

```json
{
  "events": [
    {
      "id": "work-alert",
      "enabled": true,
      "event": "quota_low",
      "provider": "claude@Work",
      "threshold": 0.9,
      "executable": "/usr/local/bin/my-quota-notice",
      "arguments": ["Work account"],
      "timeoutSeconds": 5
    }
  ]
}
```

Check the file before approving it. It must belong to you and cannot be a link or writable by others. Approval pins the rules, not the executable's contents. Editing the file requires another `enable`.

```sh
bloodbar hooks list --json
bloodbar hooks enable
bloodbar hooks test quota_low --provider claude@Work --json
bloodbar hooks watch --interval 300 --provider claude@Work --json
bloodbar hooks disable
```

**Test runs the program** with sample data. The Mac menu runs approved rules during refresh. On a headless or Linux host run `watch` continuously instead. Don't run both for the same account: each keeps its own history. Watch asks enabled accounts every five minutes by default, minimum one minute. Repeat `--provider` to select accounts; `both` means Codex and Claude, `all` means all built-in providers. CodexBar's names work too, such as `z.ai`, and so does `droid`.

| Event | When |
| --- | --- |
| `quota_low` | A window crosses the fraction used, default 0.9. This includes known extra limits, matched by ID and reported as `extra`. |
| `quota_reached` | The first window reaches 100% used. |
| `quota_reset` | A window advances past reset or becomes available after depletion. |
| `usage_updated` | A fresh reading succeeds. |
| `refresh_failed` | A refresh fails. Only the category is sent. |
| `provider_unavailable` / `provider_recovered` | A monitored status page confirms a change into or out of an outage. An unavailable page never counts as a recovery. |

The first reading establishes the baseline for transitions. Updates, failures and outage alerts are limited to one attempt per rule and account in ten minutes. Failed attempts count. Omit `provider` to match every account. A bare provider ID includes its added accounts.

Programs receive JSON on stdin, a system PATH and `BLOODBAR_EVENT`, `BLOODBAR_PROVIDER`, `BLOODBAR_TIMESTAMP`, and when known, `WINDOW`, `STATUS`, `USAGE_PERCENT`, `WINDOW_MINUTES`, `RESET_AT` and secondary window equivalents under the same prefix. `CODEXBAR_` aliases are included. Dates are UTC, percentages are fractions from 0 to 1. No account names or provider credentials are passed. No shell expansion. stdout and stderr are discarded.

Limits: 32 rules, 32 arguments, 4 KiB per argument and 32 KiB per command. Timeout: 0.1 to 300 seconds (default 10). The Mac app drops excess events above 32 simultaneous deliveries.
