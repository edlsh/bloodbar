# Cards, costs, dashboard and serve

Four commands show quotas and costs without the menu. They read the same settings and ask the same providers as the app.

They change no settings and no sign-ins, and never open a Keychain prompt. An item that needs approval shows as an error until you
allow it in the app or with `bloodbar allow`. As with `bloodbar usage`, some providers are asked through their own command-line
program, which may renew its own sign-in. BloodBar keeps small facts, such as when a service allows the next question, in
`state.json`, and scanned costs, in its settings folder. AWS charges for the spending of Bedrock, so these commands reuse an
answer, also a failure, for six hours; `bloodbar usage --fresh` pays for a new one. A request that a time limit cut off counts as
paid too, so later calls with a limit don't repeat it. The app and calls without a limit do, and wait for the answer. While AWS
answers none of them, calls with a limit show no spending and ask again after six hours.

## `bloodbar usage`

`bloodbar usage` prints one block per provider. The lines from before stay in the same order; under each quota it adds a line with a
12-cell bar, the pace and when it runs out. Trouble that a service reports adds a `Status:` line.

| Flag | Meaning |
| --- | --- |
| `--format text\|json\|toon` | Pick the output. `toon` has the same fields in the same order as `--json`, for `usage` only; `--format text` is the default. |
| `--json-only` | Same as `--json` in commands that take `--json`. |
| `--status` | Ask the services' status pages even when Settings has outages off, and say when all is well. |
| `--no-credits` | Leave Codex's credits out of the text of `usage`, and also of `cards`. |

Text from a service is cleaned so that it cannot send control codes to the terminal. With `--json`, the fields and exit codes do not change.

## `bloodbar cards`

Prints one card per provider, in as many columns as fit. `--brief` prints one table with the quota that needs attention first.
Accounts of claude-swap and tcr get cards of their own when they are on, but no line in that table.

| Flag | Meaning |
| --- | --- |
| `--provider ID[,ID]` | Ask these instead of all that are on. `both` means Codex and Claude. Names as in CodexBar work too, such as `z.ai`, and so does `droid`. |
| `--account NAME`, `--account-index N` | Ask only this account of the provider. Number 1 is the main account. |
| `--all-accounts` | Ask every account of these providers, also those that are off. |
| `--source SOURCE` | Use another source for this call only. |
| `--timeout SECONDS` | Limit for all providers together. None by default. |
| `--no-cost` | Don't scan local session logs for costs. |
| `--no-color` | Plain text. Also the default when the output is not a terminal, with `NO_COLOR`, or with `TERM=dumb`. |
| `--no-credits` | Leave Codex's credits out, including its limit-reset credits. |
| `--status` | Ask the services' status pages even when Settings has outages off. Non-brief cards say `Status: Operational`, `Status: unknown` or the service's trouble. |

`COLUMNS` sets the width; otherwise the terminal does, or 80 when the output is piped. The table needs 34 columns.
`BLOODBAR_CARDS_ENHANCED=1` or `0` turns 24-bit colours on or off. Emails are shown in full.

Exit code: 0, 3 when a provider failed, 1 for a wrong flag, 130 when stopped.

## `bloodbar cost`

Adds up the session logs of Codex and Claude on this computer, at list prices, and those of Antigravity, the Grok CLI and Muse Code once
you turn that on in their settings, and of OpenCodex once **Count costs from OpenCodex's log** is on in Codex's settings, for Codex,
OpenCode Go, Kimi, DeepSeek and Nous. Without the flags below it shows the last 30 days, and its
JSON stays as it was. There a request without a known price has the cost 0, and `unpricedRequestCount` in the same entry says so.

| Flag | Meaning |
| --- | --- |
| `--provider ID\|both` | One provider (`codex`, `claude`, `antigravity`, `grok`, `muse`, `opencodego`, `kimi`, `deepseek`, `nous`), both Codex and Claude, or an account such as `codex@Work`. Otherwise those that are on. |
| `--days N` | The last 1 to 365 days, today included. |
| `--period month-to-date\|all` | This month so far, or everything that the logs still have. |
| `--breakdown` | A line per day as well. |
| `--group-by project\|session` | A line per project, or per session. Only this shows names of folders or session IDs. |
| `--json`, `--pretty` | JSON, and with line breaks. |
| `--summary-only` | Only totals, always as JSON, for other programs. Needs `--provider codex` and at most 365 days. |
| `--remote HOST` | Also the Codex costs of another computer. Needs `--provider codex` and at most 365 days. |
| `--identified-only` | Codex requests that name themselves, added up over this and other computers. Needs `--provider codex`; `--remote` can be repeated. |

With any of them, `--json` prints one object per account with CodexBar's field names: `totals`, `daily[]` with `modelBreakdowns`, and
`projects[]` or `sessions[]` when grouped. `inputTokens` includes cached tokens for Codex, but not for Claude, as in CodexBar;
`totalTokens` counts each token once. `lastActivity` is exact to the quarter hour. The project "Not known" has costs that an older
BloodBar counted without their folder. `projects[]` lacks CodexBar's `daily[]` and `sources[]`. `--summary-only` prints CodexBar's summary, version 1.

- **When a price is missing,** the text says "no known price", or "over $4.00" for a sum of which only a part is known.
- **A cost that is not known is `null`,** never 0. `unpricedRequestCount` has the requests without a known price; their tokens count.
  `incompleteRequestCount` has those that never finished; neither their tokens nor their costs count.
- **When logs are missing,** the text says "incomplete" and why, and the JSON has `historyCoverageIsEstablished: false` with the reasons in
  `historyGaps`: `unfinished-scan` (run it again), `missing-logs` (a session continues one that is gone, or an account's folder is a link),
  `compressed-logs` (Codex compressed them before BloodBar could read them to their end; `unreadLogCount` says how many),
  `unreadable-logs` (a log of Antigravity, the Grok CLI or Muse Code, or a request in one, could not be read) and `deleted-logs` (always
  with `--period all`, and for Claude in periods over 30 days, because Claude Code deletes old logs). A log of Codex or Claude that
  BloodBar is not allowed to read is left out without a word.

**Another computer.** `bloodbar cost --provider codex --remote mini` shows this computer and `mini`, each on its own. They are not added
up, because the same session can be on both. BloodBar asks through your own SSH setup, so `HOST` is what you would type after `ssh`; ports
and other options belong in `~/.ssh/config`. It never asks for a password, and refuses a computer that SSH does not know yet or whose key
has changed. A program that keeps your SSH keys may still ask you to allow their use. BloodBar or CodexBar has to be installed there, in a
version that knows `--summary-only`; it reads its own logs and saves its own sums there, as always. Its answer has totals only, without
names of folders, models or sessions. With `--json` there is one object per computer, with `summary` or `error`.
SSH gets only the environment variables that it needs, so no keys that are in others.

**Added up over several computers.** `bloodbar cost --provider codex --identified-only --remote mini --remote box` counts each request once,
also when its session was copied to another computer. That works only for requests whose log has an ID, as newer versions of Codex write it.
The period is in UTC: from midnight on the first of the `--days` (30 unless you say otherwise) until now.

- **What is left out:** records without an ID, and requests about which two logs contradict each other. The text says how many;
  `partial: true` in the JSON means that something can be missing. Deleted and compressed logs are not in it, so the usual costs can be higher.
- **Prices** are worked out on this computer. A request whose log does not say its speed or model has none. Then `costUSD` is `null`,
  `knownCostUSD` is the cost of the others, and the text shows that amount with the number of requests without a price.
- **What the computers tell each other:** for each request a hash in place of its ID, the time, tokens, model and speed. No name of a
  folder or session. It is CodexBar's format, version 2, so either app can be on the other computer.
- With `--json` and without `--remote`, it prints just that list of this computer. `--identified-end MS` sets the end of the period, which is
  how one computer asks another for the same one.
- At most 16 other computers, all at once, and each of them once. When one fails, the others still count.

Exit code: 0, 1 for a wrong value or when one of the computers gave no costs, 64 for an unknown flag, 130 when you stop it while it waits for
another computer.

## `bloodbar dashboard`

Prints one dashboard-v1 snapshot as JSON and exits. It starts no server and needs no token. Messages go to standard error.

| Flag | Meaning |
| --- | --- |
| `--provider ID[,ID]`, `--no-cost` | As above. |
| `--pretty` | Indent the JSON. |
| `--timeout SECONDS` | Limit for all providers together, 30 by default; 0 means none. A late provider gets a row with an error, and the programs that BloodBar started for it get up to 7 seconds more to end; the command does not wait for them. |
| `--identity full\|redacted\|none` | `full` by default, `none` with `--all-accounts`. |
| `--all-accounts` | One row per provider, with its accounts in `accounts`. |
| `--output FILE` | Replace this file in one step, readable only by you. |

Exit code: 0 when a snapshot was made, even if a provider in it failed. Read each row's `error`.

## `bloodbar serve`

Serves the snapshot and a small web page. It runs until Ctrl-C and asks providers only when a request needs it.

```sh
export BLOODBAR_DASHBOARD_TOKEN="$(openssl rand -hex 32)"
bloodbar serve
```

The token is required, has at least 32 characters, and is read only from the environment, because other programs can see a command
line. The server compares SHA-256 digests, never logs the token, and does not pass it on to the programs it starts.

| Flag | Meaning |
| --- | --- |
| `--host`, `--port` | `127.0.0.1` and 8080 by default. IPv4 only. Port 0 picks a free one. |
| `--allow-plain-http` | Needed for any address other than this computer's own. The token and quotas then cross the network unencrypted; an HTTPS proxy in front of `127.0.0.1` is safer. |
| `--refresh-interval SECONDS` | How long an answer is kept, 60 by default. 0 asks for every request. |
| `--request-timeout SECONDS` | How long a request waits, 30 by default. 0 means no limit. |
| `--identity`, `--all-accounts`, `--no-cost` | As for `dashboard`, but `redacted` by default. |

### From the Mac app

Settings › Advanced › Web Dashboard runs the same server while BloodBar is in the menu bar. It is off until you turn it on.

- BloodBar makes the access key and keeps it in your login Keychain. `config.json` has only its SHA-256 digest. **Copy Key** puts the
  key on the clipboard, marked so that clipboard managers can leave it out. After **New Key**, the old one stops working at once.
- It listens on `127.0.0.1:8080`. Another address needs **Allow unencrypted access** too, and a new address asks again.
- Emails and account names are hidden by default. The choice counts for the page and for every script with the key.
- A change of the key, the names or the switch counts from the next request on. A new address or port needs a few seconds.

| Route | Token | Answer |
| --- | --- | --- |
| `GET /` | no | The page. It asks for the token and holds no data itself. |
| `GET /icons/ID.png` | no | A provider's icon, the same for everybody. Black where it is solid; the page gives it the provider's colour. |
| `GET /health` | no | `{"status":"ok","version":"…"}` |
| `GET /dashboard/v1/snapshot` | yes | The snapshot. `?provider=ID` gives one row; `?detail=shell` gives names and order at once, without asking anyone. Its `settingsSince` changes when the settings do: forget older answers then, because the same ID can stand for another account. |
| `GET /usage` | yes | The raw reports, as in `usage --json`. `?provider=ID`, and with it `&allAccounts=true`. |
| `GET /cost` | yes | Costs from the session logs of Codex and Claude. Disabled (403) with `--no-cost`. |
| `GET /accounts`, `/accounts/ID` | yes | The accounts of providers that have more than one. |

Use `?refresh=1` to bypass an older cache on data routes. Refreshes of the same data within five seconds share the reading. The web page uses this for its Refresh button.

Send the token as `Authorization: Bearer …`. Errors are `{"error":"…"}` with 400, 401, 403, 404, 405, 431, 500 or 504. A provider that
is late costs only its own row; 504 means that none of those asked has answered. Its answer is kept for the next request.

The server refuses a `Host` other than its own and an `Origin` other than its page, so a website cannot read quotas through your
browser. With `--host 0.0.0.0` any `Host` is accepted. Behind a proxy, keep `Host` as `127.0.0.1` or `localhost`. Providers that are
off cannot be asked. The page keeps the token in the tab's session storage and no quotas.

## The snapshot

`schemaVersion` 1 follows CodexBar's dashboard-v1. Times are ISO 8601 in UTC. Unknown values are `null`; ignore fields you don't know.

- `host`: `codexBarVersion` is always `null`; `bloodBarVersion`, `refreshIntervalSeconds`, `usageBarsShowUsed`.
- `staleAfterSeconds`: three times the refresh interval, at least 180.
- `providers[]`: `id`, `name`, `enabled`, `source`, `status`, `identity` (`accountEmail`, `plan`), `windows`, `credits`, `cost`, `display` (`accentColor`, `sortKey`, `priority`), `error` (`code`, `message`, `kind`, and BloodBar's
  own `reason`), `updatedAt`, `pluginDetails`, and `accounts` with `--all-accounts`.
- `cost`: `todayUSD`, `last30DaysUSD`, and `daily[]` with the `date` and `costUSD` of 30 days. `todayUSD` is null when the logs were last
  read before today. No day is later than today on this computer: what a service that counts in UTC dates one day ahead is in today's, and
  later dates are left out. Two counts say that a cost is too low, and
  are absent when it is complete. `incompleteRequestCount`: requests of Claude that never finished, which no figure includes.
  `unpricedRequestCount`: requests without a known price; their tokens are counted elsewhere. For the sums they are called
  `todayIncompleteRequestCount`, `last30DaysIncompleteRequestCount`, `todayUnpricedRequestCount` and `last30DaysUnpricedRequestCount`. When
  every request of a day is of these kinds, its cost is `null`, not 0. `incomplete` is `true` when some logs could not be read, so that all
  sums are too low. `note` says that in words, or that some requests may count twice.
- `pluginDetails[]`: the provider's own details, such as models or keys: `title` and `rows[]` with `label`, `value` and `amount`.
- `windows[]`: `kind`, `label`, `usedPercent`, `remainingPercent`, `resetAt`; `idle` marks a model family that was not used. `blocked`
  says that a longer window is used up, so nothing is left of this one until `blockedUntil`, if that is known; `usedPercent` stays what the service said.
- `accounts[]`: `id`, `label`, `active`, `identity`, `windows`, `pace`, `error`, `updatedAt`, `pluginDetails`. `pace` counts the working days chosen in Settings. Claude also lists the accounts of claude-swap
  and tcr here when they are on, with IDs such as `claude-swap:2` or `tcr:1`. Their `updatedAt` is when that program measured them.

`redacted` replaces the part before the @ of email addresses. Other names in `pluginDetails` stay visible, as in CodexBar: those of keys
and models, but also of teams and computers. Use `none` when others must not see them. Accounts of claude-swap and tcr have only their number then. `none` leaves out identities, error texts and free-text details. Both
replace the name of an added account, also in its ID; that ID works in `?provider=`.

**With `redacted`, the ID of an added account is worked out from its name.** It always stays the same, but whoever can read the answers can
try simple names, such as "Work", and see which one fits. With `none`, the ID has the account's number instead, as in `claude@2`: the main
account is 1, and the added ones follow in the order of the settings, also those that are off. When you remove an account, the later ones
move up. `?provider=` then takes these IDs and no names.

People name some quotas themselves, such as a spend cap of Cloudflare, a budget of Copilot or Bifrost, or a service behind LLM Proxy. With
`none` they are called "Budget 1" or the like, and their ID (`kind` in the snapshot, `id` in `/usage`) is `quota-1`. **So these IDs differ from
those with `redacted` or `full`.** A quota keeps its number: `quota-numbers.json` in the settings folder has the list. Without that file the
numbers start again. IDs without a chosen name, such as `session` and `weekly`, are the same in every view.

The page adds `page=1` to its requests. While **Hide personal information** is on in the app's settings, those answers never have names of
people, teams, projects or quotas, whatever `--identity` says, and accounts and quotas have numbers in their IDs as with `none`. Other
requests with the token get what the server was told to show.

### Not the same as CodexBar

Without `--all-accounts`, an added account has a row of its own. `cost.daily` and the counts of requests without a price are
BloodBar's own. CodexBar has `pluginDetails` only for plugins. There is no `--config` (use `BLOODBAR_HOME`), no `--json-output`
log, no list of extra host names, and no yearly cost history on the page.

## For another entry point

The commands live in `src/app/headless.blood` and need only `std.sys`, not macOS:

```blood
if is_headless(command) { return headless_command(command, program, at, settings, HeadlessFlags { .. }) }
```

- `program`: the absolute path of this program. `at`: home, settings folder and environment (`at.env`, as `NAME=value`).
- `HeadlessFlags`: the flags as typed; `""` means not given. It checks them itself. `headless_flags` in `main.blood` shows the mapping.
- Effects: `Housing` and `std.sys.Tty`, both in `std.sys.Host`.

Each provider is asked by a new process of `program`, so the entry point must also understand these, print one JSON `Report` per line,
and never prompt (`copy_args` in `src/app/collect.blood`):

```
usage --lines [--no-cost] [--status] [--source SOURCE] [--timeout SECONDS] --provider ID
guard --lines [--source SOURCE] [--timeout SECONDS] --provider ID
cost --lines --provider ID
```

With `--timeout`, `usage` prints a report as soon as it has the quota and again with the costs. The last one counts.

The other files: `collect.blood` asks the providers, `dashboard.blood` makes and redacts the snapshot, `term_cards.blood` draws,
`serve.blood` is the server, `web.blood` runs it for the Mac app, `serve_page.blood` is its page and `serve_icons.blood` the icons. `board_more.blood` has the costs and details of
the snapshot.
