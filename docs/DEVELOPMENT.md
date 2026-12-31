# Developing BloodBar

```sh
tools/test.sh && blood lint
tools/install.sh          # builds, replaces /Applications/BloodBar.app and starts it; the old one goes to the Trash
```

`tools/test.sh` takes the arguments of `blood test` and runs it in a macOS sandbox. A test that finds an installed Codex or Claude
Code would start it with your real sign-in, and plain `blood test` does not prevent that. In the sandbox only the system's programs,
the compiler and the tests' own files can start. Your home folder (except this project and Blood's cache), your Keychain, the apps,
`/opt`, `/usr/local` and every other computer are out of reach. The script first tries the most important of these rules, with harmless
commands and a stand-in for an installed program, and stops if one does not hold. It does not try every rule: writing into your home
folder, for example, is forbidden but not tried. Programs that listen on this Mac can be reached, but tests can stop only
what they started. The script cannot run inside another sandbox, and tests cannot use `ps`, which macOS starts in no sandbox. When
Blood's cache is empty, run `blood pkg fetch` first, because the tests cannot download packages.

macOS saves some things for a program through services that run outside of its sandbox, whatever `HOME` says. A test that used
`NSUserDefaults` or `setFrameAutosaveName:` once left a file in the real `~/Library/Preferences`. The script therefore refuses the services
for preferences, recent documents, the list of known apps, notices, login items, windows to reopen, downloads in the background, the
newer Keychain and messages to other programs, and tries this before each run. A preference that a test sets lasts only as long as its
process. Nothing is saved, and the test can pass all the same. Tests also cannot read your preferences, but AppKit still tells them
whether this Mac is light or dark.

Tests can still write files in `/private/tmp` and other shared folders outside of your home folder. The sandbox also cannot protect your
clipboard, because macOS has one service for all clipboards. A test or hidden preview must make its own with `pasteboardWithUniqueName`,
and hand it to a function that would take yours. The hidden previews run outside of the sandbox, so they must not save a preference
either, for example with `setFrameAutosaveName:`. The script reads the source with `tools/clipboard.mjs` first, and runs no test when a
line breaks one of these rules, so it needs Node. A preview is every file or folder with "preview" in its name, and every program next to
the app. The check follows calls by name. It misses a click or key that AppKit itself delivers, a function that is passed on without being
called, and C code.

After the tests, also after a failure or Ctrl-C, the script stops the programs that they started and that still run, and names them. A
run whose tests passed fails then. It never touches a program of another run or of yours. A KILL without a TERM before it gives the
script no chance to clean up, so it always leaves the running programs behind. A stand-in that waits for its test must still
end by itself, soon after the test's folder is gone, because plain `blood test` has no such clean-up.

On a busy computer a test can need more time than Blood allows. The script passes on `BLOOD_TEST_TIMEOUT_MS`, the limit for one test in
milliseconds.

Linux has no such sandbox here, so `tools/test.sh` refuses to run there, and plain `blood test` is unprotected. The Linux checks do not run
these tests: `tools/ci/linux.sh` builds the program and tries it in home folders of its own.

One test saves invented keys in the Keychain, changes and removes them. `tools/test.sh` gives it a Keychain of its own; plain
`blood test` uses your login Keychain, under a unique "BloodBar tests" service. Denial and prompt counts use a fake Keychain. No real
approval is needed. To try the app without touching your settings:

```sh
node tools/samples.mjs /tmp/bloodbar-sample
BLOODBAR_HOME=/tmp/bloodbar-sample bloodbar providers
```

## Layout

- `src/host`: HTTP through the system's curl, JSON, dates, numbers.
- `src/keychain.blood` and `src/saved.blood`: noninteractive reads and updates of the shared item. Only an explicit named
  approval can allow interaction. Never retry a denial with a different item. Use the per-user write lock across programs,
  preserve the old item on errors, and do not put credential values in reports or settings.
- `src/providers`: one function per provider. `registry.blood` is generated.
- `src/app`: menu, command line, settings, sign-ins, browser cookies and local storage.
  - `logins`: account-specific sign-in actions. For an added account, never inherit the main account's provider keys.
    A selected profile is filtered before the session is read, not after duplicate cookies are removed.
  - `safari_storage`: Droid's access token in Safari. It never looks there unless Safari's cookies can be opened.
  - `key_pages`: the buttons to the page where a key is made and to a tool's sign-in file.
  - `claude_web` in `src/providers`: claude.ai as Claude's source. An error there has only BloodBar's own words, never an answer's.
  - `claude_additions`: what claude.ai adds to Claude Code's figures for the very same account and organization. It is the last step of a
    check and has a time limit of its own. `--lines` says the complete figures before it; plain `usage` and `--json` print once, after it.
  - `switchers`: Claude accounts of claude-swap and tcr, read only. `switching`: the two clicks that start claude-swap.
  - `accounts`: added accounts, and what they may see. `wiring(id)` and `look(id)` accept `factory@Work` everywhere;
    `kind_of(id)` gives the provider.
  - `copies`: asks every provider in a short-lived process of its own, six at a time, so a slow provider, a hang or a trap
    delays or costs only that one. Inside a provider, `ctx.send_all` sends requests that don't need each other together.
  - `plugins`: runs a plugin. `plugin_list`: those that show in the menu. `wiring(id)` never answers for a plugin, so nothing that
    handles keys or sign-ins takes one for a provider; only what draws asks `shown(id, plugins)`.
  - `scene`, `charts`, `card`, `overview`, `history`, `spending` and `meter`: lay out what the menu shows, without AppKit.
    `ledger` has what was spent by day, source and model, and what a click on the spending page changes.
    `periods` has the days that the user chose for costs, `period_view` how a provider's page shows them and their lines in Settings.
    `quota` decides which one needs attention first and has the forecast (always give `quota_of` the time of the figure, `r.seen()`, and the time now), `tabs` has the open tile, the icons and what a click changes, `theme` the colours.
    `canvas` draws it with Core Graphics.
  - `voice` turns a drawing into the stops of VoiceOver, without macOS, and `voice_view` hands them over as elements when somebody asks.
    A new part of the menu needs nothing if it has words. An icon or a color that says something alone needs `means` on its item.
    `contrast` makes the same drawing stronger while macOS's "Increase contrast" is on; `ContrastAsk` is the setting the painter
    asks, so tests paint with `ContrastAsk.Fixed` and never touch a live preference.
  - `bar`: the quota that the menu bar shows and the only place that turns settings into its text. A new value is a line in
    `BAR_PARTS` and a case in `bar_part`, which gets the report, the quota behind the figure, the settings and the time.
    `bar_view` puts the result on the button, as a plain title unless a look was chosen.
  - `check_steps`, `check_notes`, `check_text`, `check_page`, `check_log`: what a check tried, and the log made from it. A step is `Copy`, so Blood refuses text in it. `check_names`
    has the only names that it can show, and `tools/generate.mjs` writes it. A new program goes into the list there. A server whose
    name the source puts together from parts shows as "another".
  - `desk`, `desk_act`: decisions and actions of the settings window, without AppKit; `hooks_desk` has its Hooks pane, `keys_desk` its Keyboard pane and `web_desk` the web dashboard's part of Advanced. `desk_view` and `desk_app` are the
    window, which runs in its own process.
  - `spending_window` is the spending window without AppKit, and `spending_app` its process, `BloodBar spending`. It draws with the same
    functions as the page in the menu. `ledger_files` reads the cost files for it, and reads session logs to the end in another copy,
    `BloodBar spending read`, that says after each round how far it is.
  - `warnings` and `more_notices` decide what is worth a notice and remember what was told in `notices.json`. `notify` and `banner`
    show it, each in a short-lived copy of the app.
  - `update` has the steps of one update, `auto_update` when they run by themselves and what the menu says about them.
    `updates_itself` is the only gate: nothing but the app in Applications may contact GitHub without a click.
  - `wiring_data`, `looks_data` and `masks_data` are generated.
  - `shortcuts` has the rules for keys, without macOS. `menu_keys` follows them: it gets the shortcuts for every app from macOS through
    `native/keys.c`, and looks for keys while a menu is open. Tests must use a stand-in for `HotKeys`, never `HotKeys.Mac`, because a
    real shortcut takes its keys away from whoever uses this Mac. The menu gives its shortcuts back while it is open, and while Settings
    records one (`keys.recording`, refreshed with a timestamp each loop; a dead or recycled PID no longer holds them). `turns_icon` says
    when the icon shortcut works with the icon choices in `bar_icon.blood`; `turn_back` clears a turned icon when the shortcut, the
    provider or the icon choice goes. In "the one chosen in the menu", `icon.chosen` remembers the page opened last.
- `src/preview`, `src/settings_preview`: save any card, any settings pane or the spending window as a picture without opening a window. `UPDATE` and
  `UPDATE_PREVIEW` draw the states of an update, `SWAP` those of claude-swap. `HIDE=1` hides names, `RESETS` is `clock` or `both`, `PERIOD` such as `rolling:90` is the chosen period of costs, and `CONTRAST=1` draws the pages, but not the icons, as with more contrast.
  `AGAIN` is a list of new sign-ins, and `LEFT_OUT` the hidden figures, separated by commas. `PACE`, `WORK_DAYS` and `DAY_MARKS`
  have the values from `habits.blood`.
- `veil` hides personal information. A provider that adds a text with the name of a person, team, project, key or computer needs a
  line there. `wall` has the clock times. `mac_day` says which day is today: add up or draw a
  provider's costs only after `by_clock`, because many services count in UTC. A sum is "so far" while a
  provider's figures end earlier, and "–" instead of $0, see `days_behind`.
- `choose` leaves figures out of the menu by a stable name, `outage` reads the parts of a status page, and `again` has the way back
  to a sign-in, the credits page and the changelogs.

## Tools

| Tool | What it does |
| --- | --- |
| `bun tools/generate.mjs` | Writes the generated files from `tools/wiring/*.json`, and `check_names.blood` from the source. Fails when a provider has no code or no label. |
| `swift tools/masks.swift` | Turns `assets/icons` into 32 x 32 shapes. Loading the SVG files in the app cost 3 MB. |
| `swift tools/icon.swift` | Makes `assets/BloodBar.icns` from `assets/icon.png`. |
| `tools/shots.sh` | Draws the README's pictures with the app's own view code and invented figures. The chart comes from `docs/benchmarks.json`. |
| `python3 -I tools/bench/run.py BLOODBAR.app CODEXBAR.app` | Compares size, memory, processor time and speed with CodexBar on invented data. Takes about 35 minutes; its output is `docs/benchmarks.json`. |
| `tools/test.sh [ARGUMENTS OF blood test]` | Runs the tests where no installed program, real sign-in or other computer is in reach. |
| `tools/check-logins.sh PATH_TO_BINARY` | Tests account-specific status lines and cancellation of a tool login in a temporary home. A sandbox keeps installed programs from starting. |
| `node --test tools/programs.test.mjs` | Fails when a test directly calls one of the few functions it knows that find or start installed programs. It misses every other way, so it is a reminder and no proof. The protection is `tools/test.sh`. |
| `node --test tools/clipboard.test.mjs` | Fails when a test or preview can reach your clipboard or save a preference, and checks the rules themselves with invented source. |
| `node --test tools/leftovers.test.mjs` | Leaves programs running on purpose, in a small project of its own, and fails when `tools/test.sh` does not stop and name them. |
| `node --test tools/folders.test.mjs` | Runs copies of scripts that get no temporary folder, and fails when one deletes the project around it. |
| `node --test tools/page.test.mjs` | Runs the script of the web page against invented answers, without a browser. It checks what the page says, not how it looks. |
| `tools/abi.mjs` | Fails when a C struct would reach macOS by address, which once crashed every dialog. `package.sh` runs it. |
| `tools/memory.sh` | Fails when an open menu piles up memory, also while a download fills the drop. `package.sh` runs it. |
| `python3 -I tools/check-install.py` | Installs, refuses and rolls back an update in a copy of the source whose app is in a temporary folder. `check-update.sh` runs it. |
| `node tools/session_logs.mjs FOLDER [MB]` | Writes invented logs of Codex and Claude Code into a home folder, for the hidden spending window. With MB each log is that much longer. |
| `tools/widget.sh test` | Checks the shared WidgetKit data and display policy. |
| `tools/ci/linux.sh` | Packages and exercises the Linux CLI, GTK desktop and Secret Service in an isolated session. |
| `tools/ci/musl.sh` | Packages the static program for Alpine and other musl systems. `tools/ci/alpine.sh ARCHIVE` tries it inside Alpine. |
| `tools/check-cli.py PATH_TO_BINARY` | Tests accounts, sources and time limits for one call, and that no program stays behind after a limit. The same sandbox. |
| `cc -pthread native/stop_test.c -o build/stop_test && build/stop_test` | Tests which programs `native/stop.c` ends, and which it leaves alone. Only small programs of its own. |
| `tools/check-agents.py PATH_TO_BINARY` | Exercises live process discovery and hook approval, delivery and timeouts. |
| `tools/check-plugins.py PATH_TO_BINARY` | Exercises the packaged QuickJS host using a loopback test service. |
| `python3 -I tools/check-details.py PATH_TO_BINARY` | Runs `bloodbar diagnose` with invented secrets in every sign-in and program, without a network, and fails when one is in the output, the JSON, the file, `--verbose` or the log. It also starts many copies at once and looks for damaged lines in the log, and holds the log to see that no result waits for it. `--show` prints the output. |
| `tools/check-web.py PATH_TO_BINARY` | Runs the menu app's web server in a temporary home: the switch, the key, the address, a port in use and the end. |
| `node --test tools/plugins.test.mjs` | Compares the plugin host's date and money rules with answers of Apple's calendar and formatter, and checks which icons it refuses. |
| `tools/compare` | Runs a port and CodexBar's own code on the same recorded and damaged answers. |
| `tools/t3-connect.mjs` | Connects T3 Code to the quota feed; `--check` shows the source, `--off` removes it. |

## Adding a provider

1. Write `pub fn name(ctx: Ctx) -> Snapshot needs { Net } fails { Failure }` in `src/providers`. `cloudflare.blood` is a
   small one with an API key.
2. Add it to `catalog`, `wiring`, `looks` and `plans` in `tools/wiring`, and its icon to `assets/icons`.
   In `wiring`, `dashboards` has the usage pages of other regions or tenants, and `charges` says what being asked costs.
   `key_pages` has the page where the user creates a key, when the dashboard is another one. Its button is called
   "Open API Keys"; `key_label` is for a page that is something else.
   `pages` has buttons for other pages of the service.
   Credits and spending next to a quota belong in `src/providers/extra.blood`, for the "Show extra usage" switch.
3. Run `bun tools/generate.mjs` and `swift tools/masks.swift`.
4. Test it with invented answers, as in `src/app/accounts_tests.blood`.

For a file or program, add the appropriate entry to `login_tool`, `login_app` or `by_folder` in `logins.blood`.
Verify that a second account can actually use it without falling back to the main account's credentials.

## Comparing with CodexBar

`tools/compare` needs `CODEXBAR_SOURCE` (a CodexBar 0.88.2 checkout) and `CODEXBAR_ORACLE` (the built checker). Accepted
differences are listed with their reason in `tools/compare/cases`. A match means "same result as CodexBar for the same
answer". It does not prove that the live service still answers that way, or that BloodBar finds your sign-in. Cloudflare AI
Gateway, and Droid's plan names, computers and company limits, are BloodBar's own and have tests instead.

## Costs

The Codex and Claude cards add up the session logs that both tools keep on this Mac, at list prices from
<https://models.dev/api.json>, fetched at most once a day; without it, built-in prices apply. After the first scan only new
lines are read. Totals equalled CodexBar's to the token and cent on 15 billion real tokens. An added account's costs come
from the logs in its own sign-in folder.

The sums are in `costs2-<source>.bin` in BloodBar's folder, which only the user can read. A row adds up the requests of one
quarter hour, session, model and speed. It never holds a text from a session, but the names of folders and sessions. Days, projects
and prices are worked out by `cost_table` when somebody looks, so a new price list or time zone needs no new scan. The menu never
loads these files; the short-lived copies do. `cost_details.blood` has the other periods, groups and totals of `bloodbar cost`, and
decides when a period is incomplete. `cost_remote.blood` asks another computer for its summary, through `ssh.blood`. `cost_identified.blood` reads the logs again for single requests, which the
sums don't have, and adds them up over several computers. `cost_book.blood` has the format, `cost_folder.blood` finds a folder's project, and
`cost_old.blood` reads the file of BloodBar up to 0.11, which stays as it is so that such a version still works. `clear_costs`
forgets everything; show `CLEAR_COSTS_NOTE` first.

When a log is deleted, its sums stay for `COST_KEPT_DAYS`, counted in whole days (`CostLog.kept`). The same requests in another
log count once: Claude's are recognized by the hash of each answer, Codex' by session, where whichever has more tokens counts. When a
continued Codex session goes on after the log that it continues is gone, what is new is added to its old sum. When `CODEX_HOME` or
`CLAUDE_CONFIG_DIR` names a folder other than the usual one, that folder has a file of its own, so `cost_open` only takes what
`cost_source` returns.

Each real folder of local logs has one owner (`cost_owner.blood`): the main account owns its own folders while it is on, an added account owns the folders it uses as sign-in folders (enabled accounts win over disabled ones, then the first added one when two share a folder; the deepest folder wins). A disabled added account still keeps its folder out of the main account. The main account counts a claude-swap folder only when no added account owns it. An added account whose folders all belong to another account shows a short note instead of costs. Old logs stored under another account's folder are dropped from a book, whether the file is still there or gone.

A refresh first looks at the size and date of every log (`cost_sight`). When they are as they were at the last scan, and no log can be
opened that could not be opened then, it reads only the sums, which are the first part of the file. After a year of use, the rest needs several times as much memory.

Two rare cases with copies of a Codex session can come out wrong. When the beginning of one log is rewritten in Codex's newer record
form while a second copy stays as it was, the difference can count twice. When the longer of two copies is deleted and the other one is
older, an amount can go missing: once the older copy is touched, moved or copied, only its own sum may count.

The Grok CLI, Muse Code and Antigravity are counted the same way once the user turns on `LOCAL_COSTS` in their settings; until then none
of their logs is opened. `cost_more.blood` has their scans, and each reader has a file of its own. An Antigravity conversation that
Tokscale copied counts from the copy until all of its own database could be read, and never from both.

A log of these programs that is there but cannot be read keeps its known sums and is tried again at each refresh. `History.short` and
`History.note` say so; "so far" is only for a scan that ran out of time. A row of a Grok session's `usage.json` holds every helper that
finished since the row before it, whichever turn started it (codeburn, checked on Grok CLI 1.0.118), so a subagent's turn counts in the
first turn of its parent that ends after it. Where that turn is too small or names other models, it counts on its own, and the note says
that it may count twice. Turning the switch off takes the costs away at once (`only_counted`) and deletes the sums, except where they have
logs that are already deleted (`drop_more_costs`).

OpenCodex is a proxy for Codex that serves other providers' models and writes one line for each request into `~/.opencodex/usage.jsonl`
(or under `OPENCODEX_HOME`). With `OPENCODEX_COSTS` at Codex, off at first, `cost_opencodex.blood` counts its requests for Codex, OpenCode
Go, Kimi, DeepSeek or Nous, whichever served them, in one `opencodex` source of its own. `cost_scan` takes the provider that was served, so
each provider sees only its own requests. Only OpenAI's own route uses OpenAI's prices; the other routes use the price list, and what has
none stays unknown, never $0.00; `nous` is a price-list provider as well. A non-OpenAI route whose price list lacks a cache price
leaves a request that used that cache class without a price, instead of charging it as input; OpenAI's own route keeps that fallback. A log OpenCodex renamed to `usage-segments/*.pending.jsonl`
keeps its name and is read on; compressed ones stay as sums of deleted logs. A refused line (`status` 400 or more) without tokens is
ignored, except 499, a client that closed the request itself; an empty line that is not refused counts as a request that never finished.
`OPENCODEX_HIDES_CODEX` looks at the days BloodBar read (91 days for reports and the usual periods): while OpenCodex has requests of Codex
there, Codex's own logs are left out of the view, but are still read so their sums return when the switch counts again. Otherwise the total
says that requests can count twice. Added accounts have neither switch.

Pi, OMP and OpenCode Go report costs by day and model themselves, with the amounts that these programs wrote down. A forked
session starts with copies of old answers, which count once. While another provider reports its own costs, such as LiteLLM,
combined spending leaves out what Pi used through it, up to the last day of that report.

Use with tokens but a cost of 0 or none counts in `unpricedRequestCount`, unless the model is known to be free: see `free_model`,
`pi_free` and `unpriced_requests`. This also holds for LiteLLM and Cloudflare. OpenRouter reports what it charged, so its 0 stays a 0.
OpenCode writes cost and tokens together, so an answer without a cost is left out as unfinished.

## The quota feed

`http://127.0.0.1:59744/limits` answers from the last refresh while the menu bar app runs. It needs a random token, of which
BloodBar keeps only the SHA-256. Of an account it shows only the name you gave it, or its number while **Hide personal information**
is on. The ID then has a part of a SHA-256 in place of the name. It is worked out from the name, so somebody who has the ID can find
a simple name, such as "Work", by trying.

## Memory

Measure after at least three minutes: macOS adds colour tables for the menu bar item as each screen redraws it.
`plain_colors` in `canvas.blood` keeps them small.

The card is painted into a picture and handed to macOS through `updateLayer`. When a view draws itself in a window, macOS uses
the graphics card and loads about 300 MB of shaders into the process for a moment; the menu then peaked at 350 to 400 MB.
`tools/memory.sh` checks this with a real window behind the wallpaper.

`leaks` reports blocks held by Blood's allocator cache; they level off
(145 blocks, 74 KB, after three minutes of refreshing every second).
