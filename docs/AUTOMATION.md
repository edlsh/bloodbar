# Local sessions and hooks

```sh
bloodbar sessions
bloodbar sessions --json
bloodbar sessions --json-v2 --pretty
bloodbar sessions focus ID
bloodbar sessions --remote [--json]
```

Lists your live Codex, Claude Code, Pi and OMP agents, in terminals, desktop apps and editors. Legacy JSON lists Codex and Claude; v2 adds Pi and OMP (provider `pi`, dialect `pi` or `omp`). IDs include the PID and start time. Focus looks up the ID again and activates an enclosing Mac app. It opens the agent's own window only if you turn that on, and never picks a tab inside a window. Projects come from working directories. JSON can contain full paths: keep it private. No process environments are read. This is local discovery; other computers are described below. Launchers that disguise their executable may not be recognised.

`source` is `cli`, `desktopApp` or `ide`. Codex runs the sessions of its app and of editors in one process, so BloodBar lists the logs that this process has open and that changed in the last 30 minutes. `pid` is then the shared process.

`state` is `active` for an agent that works and `idle` for one that waits:

- Claude Code says so itself in `sessions/PID.json` in its folder. BloodBar uses that file when it is there and its start time shows that this process wrote it.
- Otherwise an agent works if its log changed in the last two minutes. A long command without output can look like waiting.
- With several agents of one kind in one folder, BloodBar does not guess whose log is whose. An agent that does not say itself what it does then has `state` `active` and no `lastActivityAt`, and the menu and the table say `running`. The same goes for Codex terminals that let one shared process do the work; its sessions in that folder are then not listed apart from the terminals.

BloodBar reads the times of the logs, Claude Code's status files, and the opening line of a Codex log for its folder and origin. It stores nothing from these files, and it does not read what was said unless you turn on names, as described below.

To see the agents in the menu, turn on **Settings › Menu Bar & Menu › Show running agents**. It starts switched off, and BloodBar then never looks for agents by itself. While it is on, BloodBar looks every 30 seconds. A click on an agent brings its app to the front.

Three more switches are next to it. All start switched off:

- **Show names of their sessions** adds the name that you or the agent gave a session, also as `sessionName` in the JSON of `bloodbar sessions`. Names are inside the logs, so BloodBar then reads up to the first 64 KB and the last 256 KB of a running agent's log, and for Codex the end of its list of names, `session_index.jsonl`. While the menu runs, it then reads what a log gained, up to 4 MB at a time, and a name that it knows stays while the log only grows. After a restart, and in `bloodbar sessions`, a name between the first and the last part is not found. It looks only for lines that hold a name, keeps the names in memory and never saves them. A Codex session without a name shows only its folder, because Codex's own title for it would be your first message. While **Hide personal information** is on, the menu shows neither names nor folders and calls each agent by its tool, such as Claude Code, also in what VoiceOver reads. A click still finds the agent's own window. `bloodbar sessions` is not covered, like the rest of the command line.
- **Open the agent's own window** brings the window to the front whose title has the session's name or, if none has it, the folder. If none or several fit, or the app does not answer within half a second, only the app comes to the front. This needs a macOS permission that also lets an app control other apps; BloodBar uses it only to read window titles and raise one window. Up to macOS 26 it is called Accessibility, in macOS 27.0 to 27.2 Device Control and Data Access, and macOS asks for it when you turn this on. In macOS 27.3 it is **Privacy & Security › System & App Protection Override**, and macOS may not ask: click **+**, choose BloodBar, then **Choose Apps**, and add only the apps that your agents run in. Next to each app you choose **Ask First** or **At Any Time**. With Ask First, macOS itself may ask you when you click an agent; At Any Time avoids that. A click on an agent in any other app still opens that app.
- **Keep the Mac awake** stops the Mac from going to sleep by itself while an agent runs, also one that waits. If BloodBar cannot read the list of processes once, the Mac stays awake until the next look. It works without the list and then looks for agents every 30 seconds, too. The display can still turn off, and closing the lid still puts the Mac to sleep.

## Agents on other computers

Starts switched off. **Settings › Menu Bar & Menu › Show agents on other computers** adds them to the list in the menu. BloodBar has to be installed on those computers, too. `bloodbar sessions --remote` asks them once, whether the switch is on or not.

- **Which computers:** those that you name under **Computers**, as you would type them after `ssh`. Ports, keys and jump hosts belong in `~/.ssh/config`.
- **Hide personal information** gives the computers numbers in the menu, because their names and those of the users on them are personal. `bloodbar sessions --remote` and what you typed in Settings keep the names.
- **Tailscale:** a second switch also asks your own Macs and Linux computers that are online there. Computers that others share with you and servers with a tag are left out. BloodBar uses only Tailscale's separate command line tool, because the one inside the Mac app can open the app and connect it.
- **SSH:** BloodBar runs your `ssh` with your settings. It never asks for a password, never accepts an unknown or changed host key, forwards nothing, and gives up after 12 seconds. A program that keeps your SSH keys may still ask you to allow their use.
- **Environment:** `ssh` has no terminal and gets only the usual variables for your account, language, folders and SSH agent. A `ProxyCommand` that needs another variable, such as a token, does not find it here.
- **Jump hosts:** `ssh` reaches a jump host through a second `ssh` that follows only your own settings. If `~/.ssh/config` accepts unknown host keys, runs a `LocalCommand` or keeps a shared connection open, that also happens for the jump host here. Without a terminal it cannot ask you anything.
- **How often:** every minute while you use the menu, and every ten minutes otherwise or while the Mac saves power.
- **After a problem:** a computer that is switched off or not in the network is simply asked again the next time. One that drops the connection or does not answer in time rests for 2 minutes, then twice as long after each further failure, up to an hour. One whose host key is unknown, changed or revoked, or that refuses your SSH key, waits for you: it is asked again only after **Refresh** or a change of these settings.
- **What comes back:** the kind of agent, its folder's name, where it runs, and whether it works. BloodBar does not keep the full paths and saves nothing. Session names show only if you turned them on here and on the other computer.

An agent on another computer is only for reading: a click does nothing. `--json` prints one entry for each computer with `host`, `problem` and `agents`.

## Hooks

No program runs by default. On a Mac, add hooks under Settings › Hooks. They stay off until you turn on **Run hooks** and confirm the list of programs. After any change BloodBar asks again; only switching a hook off or removing one needs no new answer.

The same rules are in a file, for the terminal and for Linux. Create `hooks.json` beside `config.json` (usually in `~/.config/bloodbar`). Choose only trusted executables: they run as you, not in a sandbox. Never put credentials in arguments.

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

`disable` always wins: it stops the hooks at once, even while another BloodBar is changing the settings. `enable` then refuses, so try it again.

**Test runs the program** with sample data. When it fails, it says why; with `--json` in `reason`, which is absent otherwise. The Mac menu runs approved rules during refresh. On a headless or Linux host run `watch` continuously instead. Don't run both for the same account: each keeps its own history. Watch asks enabled accounts every five minutes by default, minimum one minute. Repeat `--provider` to select accounts; `both` means Codex and Claude, `all` means all built-in providers. CodexBar's names work too, such as `z.ai`, and so does `droid`.

| Event | When |
| --- | --- |
| `quota_low` | A window crosses the fraction used, default 0.9. This includes known extra limits, matched by ID and reported as `extra`. |
| `quota_reached` | The first window reaches 100% used. |
| `quota_reset` | A window advances past reset or becomes available after depletion. |
| `usage_updated` | A fresh reading succeeds. |
| `refresh_failed` | A refresh fails. Only the category is sent. |
| `provider_unavailable` / `provider_recovered` | A monitored status page confirms a change into or out of an outage. An unavailable page never counts as a recovery. |

The first reading establishes the baseline for transitions. For Codex and Claude, quota events need two readings of the same account: switching to another account, or to a source that names nobody, such as Claude's status line, sends none. What happened meanwhile is sent once the account is known again. Updates, failures and outage alerts are limited to one attempt per rule and account in ten minutes. Failed attempts count. Omit `provider` to match every account. A bare provider ID includes its added accounts.

Programs receive JSON on stdin and `BLOODBAR_EVENT`, `BLOODBAR_PROVIDER`, `BLOODBAR_TIMESTAMP`, and when known, `WINDOW`, `STATUS`, `USAGE_PERCENT`, `WINDOW_MINUTES`, `RESET_AT` and secondary window equivalents under the same prefix. `CODEXBAR_` aliases are included. Dates are UTC, percentages are fractions from 0 to 1.

Some values are there only when the service reports them, never as a guess or as 0:

- `USED`, `LIMIT` and `UNIT` (`used`, `limit`, `unit`): the amounts of the quota that `USAGE_PERCENT` and `WINDOW` are about, such as 41.3 of 250. `UNIT` is what the service counts in, for example `credits`. `USED` can be more than `LIMIT`. A provider without any quota window but with a budget sends what was spent, the budget and its currency, such as `USD`, with `usage_updated` only. When BloodBar could not find out whether there is such a window, it leaves the budget out. This is BloodBar's own addition: CodexBar names `CODEXBAR_USED` and `CODEXBAR_LIMIT` but sends no values, and has no unit.
- `PLAN`, `PLAN_SOURCE` and `PLAN_OBSERVED_AT` (`plan`, `planSource`, `planObservedAt`): the plan as the service names it, such as `pro`, never its title, with `usage_updated` only. Only Codex reports it. The source is `usage_response`, `oauth_claims`, `pat_whoami` or `local_rpc`.

Of BloodBar's own environment a program gets `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TERM` and `TMPDIR`, as far as they are set. Nothing else is passed on, because it could be a key. macOS starts the app with a short `PATH`, so use whole paths in a script. No account names or provider credentials are passed. No shell expansion. stdout and stderr are discarded.

Limits: 32 rules, 32 arguments, 4 KiB per argument and 32 KiB per command. Timeout: 0.1 to 300 seconds (default 10). The Mac app drops excess events above 32 simultaneous deliveries.
