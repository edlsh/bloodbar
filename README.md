<div align="center">
  <img src="docs/images/icon.png" alt="BloodBar icon: two quota bars, the lower one dripping" width="168" height="168">
  <h1>BloodBar</h1>
  <p><strong>Know when your AI runs dry.</strong><br>Quotas, reset times and spending for 123 AI services. On your desktop or in your terminal.</p>
  <p>
    <a href="https://github.com/edlsh/bloodbar/releases/latest"><img alt="Download for macOS" src="https://img.shields.io/badge/download-macOS%2014.4%2B-e5343d?style=for-the-badge&logo=apple&logoColor=white"></a>
    <a href="docs/LINUX.md"><img alt="Linux build guide" src="https://img.shields.io/badge/Linux-desktop%20%26%20CLI-111?style=for-the-badge&logo=linux&logoColor=white"></a>
    <a href="#123-providers"><img alt="123 providers" src="https://img.shields.io/badge/providers-123-111?style=for-the-badge"></a>
    <a href="https://blood-lang.org"><img alt="Written in Blood" src="https://img.shields.io/badge/written%20in-Blood-7a0f1a?style=for-the-badge"></a>
  </p>
  <p>
    <a href="#performance">Performance</a> ·
    <a href="#what-it-does">Features</a> ·
    <a href="#desktop">Desktop</a> ·
    <a href="#install">Install</a> ·
    <a href="#several-accounts">Accounts</a> ·
    <a href="#your-keys">Security</a> ·
    <a href="#command-line">Command line</a> ·
    <a href="#bloodbar-or-codexbar">BloodBar or CodexBar?</a>
  </p>
</div>

<img src="docs/images/menu.png" alt="Three BloodBar menus: a tile for every provider, the same with Codex open, and Claude open in the Color theme">

BloodBar shows how much of your Codex, Claude, Droid, Cursor, Copilot, Gemini and 117 other AI quotas is left, when they
reset, and what you spend. Red figures and bars mean one thing only: a quota is nearly used up, or will run out before it
resets. The small drop next to an update is the only other red.

It is a rewrite of [CodexBar](https://github.com/steipete/CodexBar) in [Blood](https://blood-lang.org), made to find out how
small such an app can be.

<img src="docs/images/drops.png" alt="The menu bar icon is a drop that empties with your quota: 100, 74, 50, 25, 9 and 0 percent">

<p align="center"><em>The menu bar icon is a drop. It empties as your quota does.</em></p>

## Performance

<img src="docs/images/performance.png" alt="Bar chart. App size 8.2 MB against 114 MB, memory at rest 18 MB against 51 MB, reading Codex logs 131 ms against 939 ms. BloodBar is lower in every bar.">

Measured on the same Mac with the same sample data and local server. These results are for **BloodBar 0.9.0** and **CodexBar 0.88.3**, before the new widget, Linux desktop and plugin host. They do not measure later versions.

| | BloodBar | CodexBar | |
| --- | ---: | ---: | ---: |
| App, Apple silicon code only | 8.2 MB | 114 MB | **14× smaller** |
| App as downloaded | 8.2 MB | 215 MB | **26× smaller** |
| Memory at rest, six providers | 18 MB | 51 MB | **2.8× less** |
| Highest memory during a refresh | 45 MB | 53 MB | **1.2× less** |
| Processor time in 5.25 minutes | 0.30 s | 0.43 s | **1.4× less** |
| First refresh of six providers | 414 ms | 403 ms | a tie |
| 160 MB of Codex logs, for the first time | 131 ms | 939 ms | **7.2× faster** |
| 160 MB of Codex logs, again | 12 ms | 121 ms | **9.8× faster** |
| 160 MB of Claude Code logs, for the first time | 57 ms | 540 ms | **9.4× faster** |
| 160 MB of Claude Code logs, again | 9 ms | 65 ms | **7.3× faster** |
| Memory while reading Codex logs | 15 MB | 106 MB | **7.2× less** |
| One provider, command line | 33 ms | 41 ms | **1.2× faster** |

The big wins are size, memory at rest and reading logs. Both apps found the same cost, $3,887.92 for
Codex and $411.89 for Claude. A refresh is a tie, because both wait for the same servers, and BloodBar's memory briefly
comes close to CodexBar's while it runs.

**Faster refresh in 0.9:** BloodBar now asks six providers at a time instead of one after another. With ten real accounts,
a full refresh went from 7–8 seconds to 1.5, or 3 when one service was slow. Each figure shows as soon as it arrives.

<details>
<summary><strong>How this was measured</strong></summary>

Apple M5 Ultra, 96 GB, macOS 27.3, on December 28, 2026. Raw results: [docs/benchmarks.json](docs/benchmarks.json). Run it yourself:

```sh
python3 -I tools/bench/run.py /Applications/BloodBar.app /Applications/CodexBar.app
```

- **Same conditions.** Both apps get an empty home folder, no Keychain, the same six providers, and recorded answers from a
  server on the same Mac. CodexBar runs from a copy with another bundle ID, so its real settings stay untouched.
- **Size** counts the files in the app. CodexBar's download also contains code for Intel Macs. The chart leaves that out,
  because BloodBar doesn't support them.
- **Logs** are 300 Codex and 300 Claude Code sessions, 320 MB together. Times are the median of five runs. Both apps must
  report the same total to the cent, or the benchmark fails.
- **One provider** is the median of 20 runs of the command line tool.
- **The running app** is the median of five rounds of 5.25 minutes, each with one refresh, after a first launch that
  doesn't count. Memory is what Activity Monitor shows, with all helper processes. The server takes 200 ms per answer.
  At rest, BloodBar's rounds were between 18 and 19 MB and CodexBar's between 44 and 56 MB. In one trial run before these
  rounds, CodexBar rested at 32 MB.
- **Not measured:** real services, an open menu, and more than six providers. The Mac was in normal use, so expect small
  differences when you repeat it.

</details>

## What it does

<img align="right" src="docs/images/tour.png" width="380" alt="Animation: opening Codex, then Claude, then its charts, then all spending">

**Everything at a glance.** Every provider has a tile with its limits. Click one to open it, click again to close it.

**Will it last?** A mark on each bar shows where even use would be. A line in red says when you will run out at this speed.
The chart icon shows it over time. **Settings → Menu Bar & Menu → Forecast** can put it in words, such as "12% in reserve",
count only your working days, or turn it off. While no check works, the forecast stays as it was at the last figure and only the
time goes on.

**What it costs.** Spend per day and model, from the Codex, Claude, Pi, OMP and OpenCode Go logs on your Mac, LiteLLM and
Cloudflare AI Gateway. The logs of the Grok CLI, Muse Code and Antigravity count too once you turn that on in their settings. If
OpenCodex, a proxy for Codex, is on this Mac, its log can count too once you turn on **Count costs from OpenCodex's log** in Codex's
settings: each request counts for Codex, OpenCode Go, Kimi, DeepSeek or Nous, whichever served it.
Many programs write $0 both for free use and for a model that they know no price for. BloodBar takes that for free only with a
local engine such as Ollama, or when the model's name ends in `free`. Otherwise it says that the price is not known.
**Claude API** shows what your organization pays Anthropic; see [below](#claude-api-spending).
On the page with all spending, click a day, a provider or a title to see more: one day's models, shares, weeks and months, and an
activity map that counts costs or tokens. Click the sums at the top for a window with all of it and a table of days. **Settings → Menu Bar & Menu → Combined spending** leaves a provider out of the sums.
There you can also choose the days that costs show, from today to a year, this month so far or everything the logs still say, and the
time zone in which these days begin.
A sum says **so far** while a provider's figures for some of its days are missing.
A sum such as "over $5.00" leaves out requests without a known price or that never finished, and the page says how many.

**Several accounts.** Up to 100 more across providers, each with its own sign-in and history. An account that you aren't
looking at still shows up when it runs out early.

**Droid plans.** See your plan, Droid Computer hours and how much of your Standard allowance you've used. Add a separate
account for each Factory service key and choose **API**. Turn on **Show extra usage** to see Factory Standard Credits (FSC)
in BloodBar and T3 Code's **Usage → Limits**.

**FSC used** comes from Factory's [credit report](https://docs.factory.com/api-reference/analytics) for the current
UTC month. The quota bar follows the subscription's billing period. On individual plans, **Session FSC** adds up the
credits Factory reports for [sessions](https://docs.factory.com/api-reference/sessions) opened this month (UTC).
It skips child sessions because their parent includes them. If a page or credit count is missing, BloodBar leaves out the total.

**Notices.** When a session runs out or is back. BloodBar can also warn you when a quota falls to 50% and 20% left, or to
percentages you choose, for sessions and weeks and for each provider. Other notices tell you when Codex or Claude won't last until
the reset, when a quota has started again, when Codex's week or a saved limit reset is about to end unused, and when a sign-in has
ended or worked. Warnings can also show as a large message on the screen. Turn on what you want in **Settings → General →
Notifications**. **Send a test** in the same place shows whether notices reach you.

**Outages.** An outage that a service reports shows in the menu, under its name, with the time of the service's last update. For
Claude, Codex, OpenAI, Augment and ZoomMate, a click shows which parts have trouble.

**Only the figures you want.** Each provider's page in Settings has a switch for every quota, amount and list in the menu.

**Back in with one click.** When a sign-in is missing or has ended, the page has a button that starts a new one.

**Fresh when it matters.** BloodBar asks more often while you use the menu, once more right after a quota starts again, and soon
again when the network was missing at the start. **Refresh** on an open provider asks only that one. If you want no automatic
checks, choose **Settings → General → Refresh → Only by hand**. A single failed check stays quiet; the second one in a row shows.

**Two themes.** Blood is neutral and red. Color gives every provider its own. Choose in **Settings → Menu Bar & Menu → Theme**.

**Private when you share your screen.** **Settings → Menu Bar & Menu → Hide personal information** leaves out emails, names and
organizations, in the menu, in the desktop widget, in the Linux window, in notices, on the web page and under Usage in Settings.
Accounts get numbers, and errors are shortened. Not covered: the command line, scripts that use the web dashboard's access key, and
what you typed in Settings.
It is off at first.

**Resets your way.** The time left, the time on the clock, or both, under **Resets show** in the same place.

**Made for scripts.** Everything as JSON, and `bloodbar guard` stops a job before a quota runs dry.

<br clear="right">

<img src="docs/images/charts.png" alt="A Droid plan with its computer hours, the usage history of a Claude plan, and combined spending with an activity map">

## Desktop

**One drop or one icon per provider.** On macOS, open **Settings → Menu Bar & Menu → One icon per provider**. The compact menu stays the default. In separate mode, each icon opens just that provider and its accounts. Switch back at any time without changing your provider order.

**Your choice of figure.** Open a provider in Settings and choose **Quota in the menu bar**, such as the week instead of the session. The drop and its percentage both follow it. **Menu Bar & Menu** can also add a name, which quota it is, your pace, a small bar, the time until the reset or until it runs out, your balance, or what you spent of a budget. A provider can have a text of its own, and a second quota next to the first. Size, height, two lines and a green or red mark for the pace are up to you. The icon can follow the page you opened last, the provider closest to its limit or the app in front, use the provider's own icon, mark service incidents and turn red for a minute when a quota runs low. It can also show two providers above each other or up to four at once. With one icon per provider, each account can have its own. Until you change something, the menu bar stays as it is.

**No icon to click?** If you hid BloodBar's icon, open BloodBar again from Applications, and Settings opens. If BloodBar was not running, the first time only starts it, and the second time opens Settings.

**Your keyboard.** While the menu is open, the left and right arrow keys go from provider to provider, and ⌘1 to ⌘9 open the tile at that place. **Settings → Keyboard** changes these keys. There you can also choose keys that work in any app: one shortcut opens and closes the menu, the other shows the next provider in the icon. Both have no keys until you choose some, and macOS asks for no permission. The icon shortcut works while the icon shows the first provider in the list or the one chosen in the menu; with several providers in one icon, or when the icon follows the closest limit or the app in front, it does nothing. While you record a shortcut, both pause, and recording stops when you click elsewhere, press Tab, or leave the window.

**VoiceOver and contrast.** On macOS, VoiceOver goes through the menu part by part: each provider, quota, sum and button, with the bars of a chart in a group of their own. It never says a name that **Hide personal information** hides. With **Increase contrast** in macOS's accessibility settings, the bars, charts and provider colors in the menu and its icon get stronger, too.

**Desktop widgets.** [Eight widgets](docs/WIDGET.md) show the quotas that need attention first, one account that you choose, all accounts of one provider, one account at a time with arrows to the others, charts of how a quota was used and when it runs out, or a balance or cost if you allow that. A widget reads a local snapshot and never asks a provider for credentials. It needs a signed build with widget support.

<p align="center"><img src="docs/images/widget.png" width="532" alt="Small and medium Mac widgets showing Claude Work at 6%, Codex at 69% and Grok Build at 82%"></p>

<details>
<summary><strong>Linux desktop and tray</strong></summary>

The [GTK desktop](docs/LINUX.md) uses the same providers as the CLI. You can switch accounts, watch reset times and spending, and store keys in your desktop keyring. Sign-in methods vary by platform.

<img src="docs/images/linux.png" width="580" alt="Ubuntu usage window showing quotas, an early run-out warning, and daily, weekly and monthly costs">

</details>

## 123 providers

<img src="docs/images/providers.png" alt="The icons of the providers that BloodBar supports">

<details>
<summary><strong>All of them by name</strong></summary>

Abacus AI · abliteration.ai · Aerostack · ai& · Aixy · Alibaba · Alibaba Token Plan · Amp · Antigravity · Atlas Cloud · Augment · AWS Bedrock · Azure OpenAI · Bifrost · Charm Hyper · Chatbox AI · Chutes · Claude · Claude API · Claude Platform · ClawRouter · ClinePass · Cloudflare AI Gateway · Codebuff · CodeRabbit · Codex · Command Code · Copilot · Cosmic AI · Deepgram · DeepInfra · DeepSeek · Devin · DevPass · Doubao · Droid · ElevenLabs · Exa · fal · Fireworks · FLORA · Future AGI · Gemini · GitKraken AI · Google AI Ultra · Google Developer Program · Grok · Grok Build · Groq · Helmcode · Higgsfield · Hugging Face · IBM Bob · JetBrains AI · Kilo · Kimi Code · Kiro · Langdock · Linkup · LiteLLM · LithosAI · LLM Proxy · llmman · LongCat · Manus · Meshy · MiniMax · Mistral · Moonshot / Kimi Open Platform · Morse · Munito · Muse (muse.ai) · Muse Code · Neuralwatt · Notion AI · Nous Portal · Ollama · OpenAI · OpenCode · OpenCode Go · OpenDesign · OpenRouter · Palantir Foundry · Parallel · Perplexity · Pi · Poe · Proton Lumo · Qoder · Qwen Cloud · Raycast · Replicate · Sail Research · Sakana AI · SiliconFlow · Sofya · Soniox · StepFun · sub2api · Synthetic · T3 Chat · Tavily · TinyApi · Trae CN · Tripo · TrustedRouter · TypeSafe · v0 · Venice · Vercel AI Gateway · Vertex AI · Warp · Wayfinder · Windsurf · WorkBuddy · X API · xAI · Xiaomi MiMo · xKiro · z.ai / GLM · Zed · ZenMux · ZoomMate

</details>

Most have been checked against recorded answers only. Tried with a real account: Codex, Claude, Droid, Grok, z.ai, LiteLLM,
Nous and abliteration.ai.

## Install

On a Mac with [Homebrew](https://brew.sh):

```sh
brew install --cask edlsh/tap/bloodbar
```

This installs the app and the `bloodbar` command. Then open BloodBar from Applications.

Or download the [latest release](https://github.com/edlsh/bloodbar/releases/latest) for your machine. Starting with 0.10.0, BloodBar supports macOS 14.4 or later on Apple silicon and Intel. On Linux, choose the `arm64` or `x86_64` tarball, or the one with `linux-musl` in its name for Alpine, and follow the [Linux guide](docs/LINUX.md).

1. On Mac, unzip the `macos-arm64` (Apple silicon) or `macos-x86_64` (Intel) ZIP.
2. Drag **BloodBar.app** into Applications and open it. It is signed with Developer ID and notarized by Apple.
3. Click the drop in the menu bar, then the gear. Choose **Add Provider…** and turn on yours. A new install already has those of
   Codex, Claude, Gemini and Antigravity that it finds on your Mac. **Settings → General → Find installed providers** looks again and
   asks before it turns one on.

If an item is locked, click **Allow Keychain Access…** in the menu, and macOS asks you. For the `bloodbar` command, open
**Settings → Advanced** and link it.

Sign-ins with a command line tool open in your Mac's default terminal, or in the one you choose in **Settings → General → Terminal**:
Terminal, iTerm, Ghostty, Warp or Rex.

<details>
<summary><strong>Update</strong></summary>

BloodBar updates itself in a quiet moment: after ten minutes without the menu, and never while Settings, a sign-in or a permission prompt is open. The bottom line of the menu says **Update to X** before that. Click it to update right inside the menu without opening Settings — the menu stays open with a live filling drop and progress animation through **Checking…**, **Updating…**, **Verifying…** and **Restarting…**. Afterwards the line says **Updated to X** once, or **Update failed** in orange, which retries right inside the menu.

In **Settings → General → Automatic updates** you can choose **Check daily** or **Off** instead of **Install when idle**. A choice that you saved earlier stays. Only the app in Applications updates itself.

To look yourself, choose **More → Check for Updates** in the menu (stays right in the menu) or **Settings → General → Check Now**.
One click on **Update** downloads, verifies and restarts. It needs Apple's Command Line Tools (`xcode-select --install`), but no
GitHub account. Versions up to 0.11.0 also need [GitHub CLI](https://cli.github.com/), signed in, to update themselves.
You can cancel during the download. BloodBar is replaced only when the download matches GitHub’s SHA-256,
the app is signed by BloodBar’s Apple team, and macOS accepts its notarization. The updater only replaces
`/Applications/BloodBar.app`. Closing Settings before the restart discards the download.

With Homebrew, `brew upgrade` works too. See [Homebrew and automatic updates](docs/UPDATES.md).

You can also run `tools/deploy.sh` in a checkout, with the macOS command line tools installed. It
downloads and verifies the latest stable release, refuses downgrades, and moves the previous app to the Trash only after the
new one starts.

</details>

<details>
<summary><strong>Build it yourself</strong></summary>

Build on an Apple silicon Mac with [Blood](https://blood-lang.org) 0.0.30, Node 22+ with npm, and Xcode Command Line Tools with Apple Clang 17+. To cross-compile for Intel, run `tools/package.sh build/intel/BloodBar.app x86_64` with Rosetta available for the checks.

```sh
git clone https://github.com/edlsh/bloodbar && cd bloodbar
tools/install.sh
```

This builds the app, puts it in `/Applications`, links the `bloodbar` command into `~/.local/bin` and starts it.

The local build uses an ad-hoc signature. macOS may ask again after an update. BloodBar never starts a batch of prompts.

</details>

## Several accounts

<img src="docs/images/settings.png" alt="The settings window with the two accounts of Droid">

1. In **Settings**, open a provider and click **+** next to its accounts.
2. Enter a name such as *Work* and click **Add**. Settings opens **Sign-in** for that account.
3. Pick a method below, then check that the account and plan are the right ones.

In the menu, open the provider's tile and use the button at the right to switch. Switching doesn't change your menu bar order
or stop the others from refreshing.

<details>
<summary><strong>Ways to sign in, and what stays separate</strong></summary>

| Method | How it works |
| --- | --- |
| Sign in on the web | On a second account, **Sign In…** opens a private profile in a supported Chromium browser. You can instead select an existing **Browser profile**. |
| Key or pasted session | Save the second account’s own key or header in its secure field. Never put a key in a command argument. |
| Command line tool | **Sign In…** starts the installed provider tool in Terminal with a separate home for an added account. To reuse an existing sign-in instead, set **Options → Sign-in folder**. |
| Desktop app | Cursor, Windsurf, Devin and Kimi can open with a separate data directory. Some app versions may ignore profile switches. |
| Status line | For Claude or Antigravity, select **Source → Status line** and configure the agent to run the command shown for that account. |
| GitHub Copilot | Save a GitHub token, or supply your OAuth app's client ID with device flow enabled. The browser session for budgets is separate. |

The tile shows the account you chose last, and any other one that runs out early.

For Droid, Command Code, Venice, Xiaomi MiMo and Groq, **Source → Browser session** uses only the web sign-in and **API** uses only the key.
**Automatic** tries the key first. For Venice it never reads a browser, so choose **Browser session** to see a subscription's credits.
For Groq, **Automatic** uses the browser when there is no key or the key gives no figures, but only if another provider that is on
already reads your browsers, or you turn on **Use browser sign-in** for Groq. Command Code and Xiaomi MiMo count only with
**Browser session** as their source, because with a key they read no browser. Only Enterprise keys give live rates; the browser session
shows spend, tokens and models of the last 30 days (UTC) for every account.

**Palantir Foundry.** In **Settings → Providers → Palantir Foundry**, enter your platform's HTTPS address and an
access token for your account. BloodBar asks Foundry directly for the signed-in user's AIP usage. You can also set
`FOUNDRY_BASE_URL` and `FOUNDRY_TOKEN` in the environment.

The card shows this month's input and output tokens, requests and rate limit hits in UTC. T3 Code shows the token and
request counts under **Usage → Limits**. Set a monthly token budget if you want a progress bar. The budget is local to
BloodBar and leaves [Foundry's rate limits](https://www.palantir.com/docs/foundry/aip/llm-capacity-management) alone.

For dollar amounts, enter the resource ID (RID) of your [Granular Usage Data export](https://www.palantir.com/docs/foundry/administration/internal-dataset-export)
in Settings or set `FOUNDRY_USAGE_DATASET_RID`. With **Show extra usage** on, BloodBar runs a
[read-only SQL query](https://www.palantir.com/docs/foundry/api/sql-queries-v2-resources/sql-queries/execute-sql-query)
against that dataset. Your token needs permission to query it. Both apps show this month's USD charges attributed
to your user ID, with the latest charge date. Foundry bills some [AIP usage](https://www.palantir.com/docs/foundry/aip/aip-compute-usage)
to projects or resources. Those charges stay out of your total.

The export can lag behind live usage. BloodBar reuses a bill for six hours. Choose **Check Now** for a fresh read.
If the export is missing or has incomplete prices, you can still see your token counts.

Your account needs permission to read its enrollment and AIP usage. The enrollment API is in preview and the internal
usage endpoint can change. Follow [Palantir's authentication guidance](https://www.palantir.com/docs/foundry/platform-security-third-party/user-generated-tokens)
when choosing an access token.

Kilo's settings list your organizations after **Check Now**. Turn one on to see its credits next to your personal account.

For Grok Build (Cursor), the list of browser profiles shows the account of each one after **Check Now**, also while the figures come
from the app.

Augment: **Refresh Session** in the menu asks its site about your browser session at once. **Keep the browser session alive** does so
during the usual checks, at most every 30 minutes. It is off by default.

In Safari, BloodBar also reads the access token that Droid's site keeps there, but only if it may already read Safari's cookies. It uses
that token last, when no other browser sign-in works.

For z.ai, **Options → Server address** is the one server for the quota, the charts and the balance. BloodBar refuses an address of
the other region, so that your key isn't sent there.

Muse Code: when macOS does not let BloodBar read Muse's sign-in, **Automatic** asks the installed `muse` for its usage instead.
**Command line tool** always does that, and **OAuth sign-in** never does. While your login Keychain is locked, BloodBar never starts `muse`.

Gemini CLI: **Use another Google account** signs in in an empty folder first. The present account is replaced only when the new
sign-in is complete, so cancelling changes nothing. Quit Gemini CLI first: one that is still open could save its old sign-in again.

Right-click a provider in the Settings sidebar to refresh the account that needs attention first, sign in, edit a key, open its
dashboard, or turn it on or off. For AWS Bedrock, where a check costs money, it opens the page with the costs instead.

The button next to the search field sorts the sidebar by name, which leaves the menu as it is, or brings back the usual order for
both. **⌘Z** takes back a new order, and **⌘[** and **⌘]** go back and forward through the pages you opened. A colored dot on an
icon means that the service reports trouble.

BloodBar keeps added accounts separate by default. Provider tools may still use a system-wide login or open a browser
already signed in to another account. Verify the identity before granting access. If the service reports matching
identities, BloodBar flags the duplicate. An added account can get another name at the end of its page. That changes only what is
shown: its ID, keys, folder and history stay. Close the account’s sign-in windows before removing it. Removal deletes
its BloodBar keys and private profile, not an existing profile or custom folder that you selected.

The page of a provider that is on also says which source brought the current figures and, for Codex, Claude Code, Gemini CLI, Grok,
Kimi, Kiro and Mistral Vibe, which version of the tool is installed. BloodBar runs the tool with `--version` for that, again only after
an update of it. Claude Code is not started: its version comes from its files.

</details>

<details>
<summary><strong>Codex: sources, workspaces and other apps' sign-ins</strong></summary>

| Source | What it uses |
| --- | --- |
| Automatic | An access token in Codex's `auth.json`, else its ChatGPT sign-in, else the installed Codex |
| OAuth sign-in | The ChatGPT sign-in. When it has ended, BloodBar asks the installed Codex, which renews it. |
| Access token | Only the personal access token in `auth.json` |
| Command line tool | Only the installed Codex |

- **Workspace** lists the ChatGPT workspaces of each account after its first check. If the chosen one is gone, BloodBar says so
  and never shows another one instead. In a terminal: `bloodbar set --provider codex --name CODEX_WORKSPACE --value "Name or ID"`.
  The command line tool and an access token only know their own workspace.
- **Use another app's sign-in** is off by default and for the main account only. When Codex has no sign-in in `~/.codex`,
  BloodBar then uses the one in `~/.config/codex`, or OpenCode's ChatGPT sign-in, and Settings says which.
- When the week suddenly drops to almost nothing before its reset, BloodBar asks again. It keeps the last figures for one more
  check at most.

</details>

<details>
<summary><strong>Claude: Claude Code or claude.ai</strong></summary>

| Source | What it uses |
| --- | --- |
| Automatic | Claude Code's sign-in, else its status line. Never a browser. |
| OAuth sign-in | Only Claude Code's sign-in |
| Status line | Only what Claude Code last told its status line |
| Browser session | Only claude.ai, with the sign-in of your browser |

- **Browser session** also shows the balance of bought credit, when the plan renews or ends, the weekly Duet credit, and whether a team seat
  is Standard or Premium. BloodBar then doesn't look at Claude Code's sign-in.
- **Add balance and plan from claude.ai** is off by default. It adds the balance, the renewal or end date and the kind of team seat to
  the figures of Claude Code's sign-in, but only when the browser is signed in to the same account and has the same organization.
  Otherwise nothing is added, and Settings says why. Figures from the status line don't say whose they are, so nothing is added to them.
  The menu shows the usual figures at once, and the balance follows or is left out after at most 4 seconds. `bloodbar usage` prints
  everything together, so it can take that much longer. `bloodbar guard` doesn't ask claude.ai.
- **Browser profile → Claude desktop app** uses the sign-in of that app instead of a browser's. BloodBar looks at it only after you choose
  it, and macOS asks you only after you click **Allow…**.
- **Organization** lists those of the browser's sign-in after the first check. If the chosen one is gone, BloodBar says so and never shows
  another one instead. In a terminal: `bloodbar set --provider claude --name CLAUDE_ORGANIZATION --value "Name or ID"`.
- BloodBar sends only the session key, only to claude.ai, and only reads there. It never signs you in or out.
- When claude.ai asks for a check that only a browser can pass, BloodBar says so and doesn't try to get around it. Another network can help.

</details>

<details>
<summary><strong>Antigravity: agy and its status line</strong></summary>

- **Automatic** asks `agy` for its quota. If that fails, BloodBar shows what `agy` last sent to the status line. If BloodBar already has
  newer figures, those stay, with their age and the reason why `agy` failed. **Command line tool** and **Status line** use only the one.
- When `agy` fails, BloodBar says whether time was up, the network failed, the account is not eligible, or `agy` is signed out. It never
  shows `agy`'s own words, because they can hold addresses of your account. For anything else, `agy usage` in a terminal tells more.
- `agy` cannot use a check to update itself.
- Figures from the status line are as old as `agy`'s last message with a quota, and BloodBar shows that age. A message without a quota
  changes nothing. `bloodbar guard` doesn't count on figures older than 15 minutes.
- **Weekly limit reached** next to the five hours means that they can't be used before the week starts again.
- With figures from the status line, the menu, its charts and the menu bar leave out a model family that you never used while another
  one is in use. With figures from `agy` itself they show all of them. Settings always does.
- **Options → Fullest quota in the menu bar** shows the five-hour or weekly quota with the least left, of all families. It is off by
  default; then Gemini comes first. A quota that you chose under **Quota in the menu bar** counts more.
- The chart of a quota that names no period shows what BloodBar saw, at most once an hour. It doesn't guess resets or fill gaps. It goes
  when nothing new came for two weeks.
- When there are no figures at all in **Automatic**, the error also says how many conversations with Antigravity are on your computer.
  BloodBar counts the files by name and never opens them. A conversation in two folders counts once.

</details>

<details>
<summary><strong>Where BloodBar looks for command line tools</strong></summary>

Some providers need an installed tool, such as `codex`, `agy`, `grok` or `gcloud`. BloodBar looks in this order:

1. The program that you chose yourself.
2. The folders in its own `PATH` and the usual ones, such as `~/.local/bin` and `/opt/homebrew/bin`. Also `~/.grok/bin` for Grok, and
   `~/.claude/local` and `~/.claude/bin` for Claude Code.
3. Inside apps: ChatGPT and Codex for `codex`, Gemini for `agy`.
4. The `PATH` of your login shell, for example for tools installed with nvm.

BloodBar starts that shell only when a tool of a provider that is on is found nowhere else. One answer counts for all tools for a day.
After you installed something, **Refresh Now** and **Check Now** ask again. The shell runs its start-up files and gets three seconds.

| Tool | Choose it in | If the chosen program can't run |
| --- | --- | --- |
| `agy` | **Settings → Antigravity → Options**, or `ANTIGRAVITY_CLI_PATH` | Error |
| `grok` | **Settings → Grok → Options**, or `GROK_CLI_PATH` | Error |
| `claude` | `CLAUDE_CLI_PATH` | Error |
| `codex` | `CODEX_CLI_PATH` | The search goes on |
| `aws` | `AWS_CLI_PATH` | The search goes on |
| `hermes` | `HERMES_CLI_PATH`. For Google AI Ultra, OMP is then not asked. | The search goes on |
| `omp` | `OMP_CLI_PATH`. For Google AI Ultra, Hermes Agent is then not asked. | Error |

Settings counts before the variable, and a choice is for all accounts. Apps opened from Finder usually don't get variables that you set
in your shell's files. During a check, a tool gets no program that opens a browser, so no sign-in page appears by itself.
**Sign In…** can open one.

</details>

## Accounts of claude-swap and tcr

If you manage Claude accounts with [claude-swap](https://github.com/realiti4/claude-swap) or
[tcr](https://github.com/dhkts1/teamclaude-rs), BloodBar can show them below your Claude figures, each with the age of its
figures. Both are off until you turn them on in **Settings → Claude → Options**.

**claude-swap changes Claude Code's sign-in, and only after you click.** In the Mac menu, next to an account or below **More**:

- **Switch Claude Code to …** has claude-swap switch to the account it names. BloodBar then checks Claude at once.
- **Update with claude-swap** has claude-swap ask for new figures. It may renew its saved sign-ins, and macOS may ask for your
  Keychain.

<details>
<summary><strong>What BloodBar reads and starts</strong></summary>

- **claude-swap** 0.17 or newer. The Linux window shows its accounts but has no switching.
  BloodBar reads its account list (`sequence.json`) and its last figures (`cache/usage.json`), and nothing else in its folder. A
  refresh and **Check Now** never start it, so the figures are as old as its own last check.
- Before a switch, BloodBar reads the list again. If the number no longer belongs to the same account, or the account has another name
  than the button said, nothing is switched, and the menu shows the new list at once. If the list cannot be read, the buttons go away and
  the menu says why.
- Accounts that could be taken for each other, such as one email in two organizations, start with their number in the program's list.
- When claude-swap warns about something after a switch, the menu shows it. For example, it puts a sign-in aside that it does not manage,
  and says how to add it.
- BloodBar never stops claude-swap halfway and never starts it twice. It goes on when you quit BloodBar.
- After a switch, a running Claude Code can take a while to use the new account. By claude-swap's
  [documentation](https://github.com/realiti4/claude-swap/blob/main/docs/auto-switch.md#running-alongside-claude-code), it can also
  stop an open session with a question and end background agents in it. `cswap config set claude.disableAccountDialog true` lets
  sessions that you start later carry on; the new account then sees what was said in them. BloodBar never changes that setting.
- An account counts as **in use** only when claude-swap and BloodBar's own check of Claude agree.
- **tcr** has no switching, because it shares requests between its accounts itself. BloodBar runs `tcr list --json` at each check, if
  `~/.config/tcr.json` exists. It never opens that file, which holds sign-ins. There are figures only while tcr's proxy runs. BloodBar contains none of tcr's code; its licence allows
  noncommercial use only.
- When a limit has started again since the last figures, it shows as not known.
- An added account can use one of claude-swap's folders as its **Sign-in folder**. BloodBar only reads there and never renews that sign-in.
  Its checks use the same sign-in as claude-swap's own, so both can count toward Anthropic's limit on how often usage may be asked.
- These are not BloodBar accounts: they have no history, no notifications and no place in the menu bar.
- If a program isn't in a usual folder, enter its path in the same options.

</details>

## Claude API spending

**Claude** shows the limits of your subscription. **Claude API** is a provider of its own for an organization in the Claude
Console: today so far, yesterday, the last 7 and 30 days, and the largest costs by model. It is off until you turn it on.
Before that, no check uses its key or sends it anywhere. Settings only looks whether one is saved.

1. An admin of the organization creates an [Admin API key](https://platform.claude.com/keys/admin-keys). Such a key can also
   manage the organization, so give BloodBar one of its own that expires. BloodBar only reads with it.
2. In **Settings → Add Provider…**, turn on **Claude API** and save the key. In a terminal, `bloodbar key set --provider claudeapi`
   reads the key from standard input, saves it and turns Claude API on.

<details>
<summary><strong>What the amounts mean</strong></summary>

- The amounts are Anthropic's own, after discounts and before credits. Days are in UTC.
- Anthropic reports usage after about 4 hours, sometimes 24. **Reported until** says how far the amounts reach. A day without a
  report yet says **Not reported yet**, never $0. Anthropic can already report a part of a later day; it counts, and says **so far**.
- BloodBar asks once an hour. **Refresh Now** and **Check Now** ask at once.
- **Spending by workspace** is a switch in the provider's options, off by default. It needs one more request.
- The report is a beta of Anthropic's. When it changes its form, or is longer than BloodBar reads, you get an error and no amount.
  Organizations with HIPAA readiness cannot use it.
- One check sends at most 30 requests, because an organization has 60 a minute for all its programs.
- After a change of a saved key, the old amounts are gone at once. BloodBar notices another key in the environment only when the menu
  or the Linux window starts.

</details>

## Your keys

**No telemetry.** BloodBar talks to your providers, their status pages, and [models.dev](https://models.dev) for prices once a
day. Saved keys go in the Mac login Keychain or Linux Secret Service. The Mac app looks for updates on GitHub once a day, unless you turn that off. [Hooks](docs/AUTOMATION.md) run local programs with your user permissions; [plugins](docs/PLUGINS.md) have a separate, restricted runtime. Neither runs without approval.

<details>
<summary><strong>How keys and sign-ins are handled</strong></summary>

- BloodBar stores new keys together in one login Keychain item, **BloodBar · Saved keys**. One approval for that item
  covers all the keys in it. BloodBar selects the named account and field for each request.
- **Upgrading from 0.4.0 or earlier?** Click **Import…** next to one old key to copy it into Saved keys. The original stays
  in Keychain. Existing items have their own macOS permissions, so importing them may require one approval apiece.
- Claude Code, browsers and other apps control their own items. Their credentials are not imported into Saved keys.
  If you decline, BloodBar stops. It does not ask for the next item.
- A provider's sign-in comes from what you saved, then your environment, then the files of tools such as Codex or Claude
  Code, then a browser that is signed in. BloodBar reads other tools' sign-ins and never renews or changes them.
  Only [claude-swap](#accounts-of-claude-swap-and-tcr) does, after you click its item in the menu.
- For Claude, BloodBar asks Anthropic whose sign-in it is, to show the email. It asks once for each token, and Claude Code gets a new
  one every few hours. BloodBar also names the version of the installed Claude Code. It reads that from file names and `package.json`,
  and never starts Claude Code for it.
- Background reads are noninteractive. **Allow Keychain Access…** in the menu has macOS ask at once, for that one item. Only the named
  **Allow…** or **Import…** action can request an interactive read. For the CLI, use
  `bloodbar allow --provider ID --name ITEM` with an item from `bloodbar usage`.
- **Settings → Advanced → Keychain access** can be turned off. BloodBar then reads, saves and deletes nothing in the login Keychain, also
  not in its helpers, plugins, the command line, the web server or notices. Saved keys stay where they are and work again when it is
  turned back on. Stops: saved keys, Claude Code's sign-in from the Keychain, browser sign-ins that need the Keychain, and app or editor
  sign-ins kept in the Keychain (Cursor and Devin Safe Storage, Zed, Muse, and providers whose local files are decrypted with a Keychain
  password). Providers that read a file or an environment variable go on. A provider that needed the Keychain says **Keychain access is
  off** until you turn it back on. Keys of accounts removed meanwhile are deleted once access is back on. Linux has no such switch: its desktop keyring is
  handled there. Turning the switch off in this version is not understood by 0.11.1, which would use the Keychain again if you went back.
- BloodBar reads a browser's sign-in anew for each check and stores no copy of it. After you sign in again in the browser, the next
  check uses the new one, and there is nothing to clear. `bloodbar allow` is needed only while macOS keeps the browser's key locked.
- Private sign-ins live in `~/.config/bloodbar/accounts/`, accessible only to your Mac user. External tools decide
  how they store their own sessions. Treat the whole folder as sensitive.
- A key goes only to its provider's address, or to the server that you entered. An address from an environment variable
  counts only with a key from the environment.
- There is no telemetry. BloodBar talks to your providers, their status pages, other computers of yours if you turn that on, and [models.dev](https://models.dev) for
  prices once a day.

</details>

## Behind a proxy

BloodBar's own requests can go through an `http://`, `https://` or `socks5://` proxy. That covers the providers, prices, status pages,
updates and plugins. The first of these that names a proxy counts:

1. **Settings → Advanced → Proxy**, for example `http://proxy.example:8080`. In `config.json` it is `proxy`. The word `direct` there
   means no proxy at all, whatever your environment or macOS says.
2. `https_proxy` or `all_proxy` in the environment, for example of a terminal.
3. The HTTPS or SOCKS proxy in macOS's network settings.

Private addresses and names ending in `.local`, `.localhost` or `.ts.net` are always asked directly. `no_proxy` adds exceptions to the
last two, and macOS's own list adds more to the third. Neither changes a proxy that you entered in Settings.

- **BloodBar never goes around the proxy.** When the proxy fails, or macOS does not say which one it uses, you see an error.
- **Automatic configuration (a PAC file) is not read.** If macOS uses only that, BloodBar connects directly, and Settings tells you to
  enter the address yourself.
- A proxy that needs a name and password does not work. BloodBar does not accept them in the address.
- Programs that BloodBar starts, such as `codex`, or a browser for a sign-in, follow their own settings.

## Command line

```sh
bloodbar usage                                       # everything that is on; add --json for scripts
bloodbar cost                                        # from the logs on this Mac, last 30 days
bloodbar cost --period month-to-date --group-by project    # or --days 7, --group-by session, --breakdown
bloodbar cost --provider codex --remote mini         # this computer and another one, through your SSH
bloodbar cost --provider codex --identified-only --remote mini    # both added up, copied sessions counted once
bloodbar guard --provider claude --window session --min-remaining 20 --timeout 20 && ./long-job.sh
bloodbar usage --provider claude --account Work --source oauth      # one account and source, only this time
bloodbar usage --status --no-credits                  # ask the status pages; leave out Codex credits
bloodbar usage --format toon                          # JSON fields as TOON for agents
bloodbar diagnose --provider claude                  # what was tried and why it failed, safe to send to someone
bloodbar account add --provider factory --name Work
bloodbar account rename --provider factory@Work --name Office   # changes only the name that is shown
bloodbar login --provider factory@Work --with web    # or save the key in Settings
bloodbar usage --provider factory@Work
bloodbar profiles                                    # available Mac browser profiles
bloodbar cards --brief                               # compact terminal table
bloodbar dashboard --identity none --pretty          # JSON snapshot without identities
bloodbar sessions                                    # running Codex, Claude, Pi and OMP agents, working or waiting
bloodbar hooks list                                  # local event rules, disabled by default
bloodbar plugins list                                # local JavaScript and TypeScript providers
bloodbar help                                        # or bloodbar usage --help for one command
```

`bloodbar usage` keeps its lines as before and adds a line under each quota with a bar, the pace and when it runs out. Trouble that a service
reports shows as `Status:`. `--status` also asks the status pages when Settings has outages off, and says when all is well. `--no-credits`
leaves Codex's credits out of `usage` and `cards` (including its limit-reset credits). `--format text|json|toon` picks the output and is
for `usage` only: TOON has the same fields in the same order as `--json`. `--json-only` is the same as `--json` in commands that take
`--json`. Text from a service is cleaned so that it cannot send control codes to the terminal. With `--json`, the output does not change.

`bloodbar guard` also says blocked while a used-up longer window stops the one you name, such as the week for a session, or the month for a week.
A blocked window counts as 0% left. `--json` then names the longer window in `blockedBy`, with `blockedUntil` if that is known, and
`remainingPercent` stays what the service said. `--fail-open` only covers what isn’t known, so a used-up week still ends in exit code 1.
Paid credits don’t count. With `--timeout`, a slow service ends in exit code 69 after that many seconds; without it, a check can take minutes.

**When a provider fails,** its page in Settings has **Details of this check**: the sources that BloodBar tried, the servers with their
HTTP status, the browsers it searched, and which program it uses. You can copy them or save them as a file in the settings folder. They
come from the last check, and looking at them starts no new one. `bloodbar diagnose` checks now and prints the same, as JSON with `--json`
or into a file with `--output FILE`. Neither has keys, cookies, email addresses, account names or answers in it. A folder that is not one of
the usual ones shows only as "your own folder" or "a folder from your PATH", and a server of your own as "another server".

**When it fails only now and then,** turn on the log on a Mac under Settings › Advanced. It is off by default. You choose whether it has only
problems, every check, or every step. It is made from the same details, so it has no keys, account names or answers either. The file is
`bloodbar.log` in the settings folder, only you can read it, and together with one older file it stays below 1 MB. Both stay when you turn the
log off, until you click **Delete** there. No figure waits for the log, so an entry can be missing when several copies of BloodBar write at once.
On the command line, `--verbose` (or `-v`) with `usage`, `guard` or `diagnose` says on standard error what BloodBar asks and what came of it,
while the check runs.

**Web dashboard.** On a Mac, turn it on under Settings › Advanced; it is off by default. In a terminal, set `BLOODBAR_DASHBOARD_TOKEN` to a random value of at least 32 characters, then run `bloodbar serve`. The server listens on `127.0.0.1:8080` by default. Use the token in the page or send it as a bearer token. Don't put it in a URL. While the page is open it asks the providers again about once a minute: that is the server's own rule, and **Only by hand** in BloodBar's settings does not stop it. Close the page or stop `serve` to end it.

[Cards and HTTP API](docs/HEADLESS.md) · [Sessions and hooks](docs/AUTOMATION.md) · [Plugin guide](docs/PLUGINS.md)

**T3 Code:** `node --experimental-import-meta-resolve tools/t3-connect.mjs` adds BloodBar's figures to Usage → Limits.

## BloodBar or CodexBar?

[CodexBar](https://github.com/steipete/CodexBar) is the original. BloodBar keeps the compact tile menu, Droid plan and computer details and Cloudflare AI Gateway spending limits. Both projects offer desktop and terminal tools, but they aren't interchangeable.

| If you need… | BloodBar's implementation | Where CodexBar goes further |
| --- | --- | --- |
| Desktop access | Mac menu and widgets, GTK window and tray on Linux | More widget layouts and Mac versions before 14.4 |
| Terminal and browser | `cards`, `dashboard`, token-protected `serve` | More server settings and history views |
| Session monitoring | `sessions` and, if you turn it on, the menu list local agents, working or waiting, and can activate their Mac app or window. Session names, keeping the Mac awake and agents on other computers over SSH are optional | Opening an agent on another computer |
| Automation | `hooks` for quota and service changes, `plugins` in the Mac menu and the terminal | In-app plugin management and browser sign-ins for plugins |
| Installation | Signed Mac app, private Homebrew cask and automatic updates | Public Homebrew distribution |

## Good to know

- This is an experiment. Blood itself is pre-alpha.
- The comparison suite replays recorded answers, with exceptions listed in [`tools/compare/cases`](tools/compare/cases).
  It does not test every login method against a live service.
- Costs are estimates at list prices, not your bill.

## Development

```sh
tools/test.sh && blood lint
```

- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): the layout, how ports are compared with CodexBar, how to add a provider, and
  how memory is kept low.
- [docs/RELEASING.md](docs/RELEASING.md): the version, tag and signing workflow.
- `bash tools/shots.sh` redraws the Mac previews and benchmark chart. The Linux screenshot is from an Ubuntu virtual display. All screenshots use invented data.

## Thanks

To [Peter Steinberger](https://github.com/steipete) and CodexBar's contributors, whose work this is built on. Provider
names, icons and protocol details come from CodexBar under the MIT licence; see [THIRD_PARTY.md](THIRD_PARTY.md). BloodBar
is not affiliated with CodexBar or with any of the providers.
