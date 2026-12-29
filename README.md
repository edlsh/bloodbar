<div align="center">
  <img src="docs/images/icon.png" alt="BloodBar icon: two quota bars, the lower one dripping" width="168" height="168">
  <h1>BloodBar</h1>
  <p><strong>Know when your AI runs dry.</strong><br>Quotas, reset times and spending for 121 AI services, in one small macOS menu.</p>
  <p>
    <a href="https://github.com/edlsh/bloodbar/releases/latest"><img alt="Download for macOS" src="https://img.shields.io/badge/download-macOS%2015%2B-e5343d?style=for-the-badge&logo=apple&logoColor=white"></a>
    <a href="#performance"><img alt="8.2 MB app" src="https://img.shields.io/badge/app-8.2%20MB-111?style=for-the-badge"></a>
    <a href="#121-providers"><img alt="121 providers" src="https://img.shields.io/badge/providers-121-111?style=for-the-badge"></a>
    <a href="https://blood-lang.org"><img alt="Written in Blood" src="https://img.shields.io/badge/written%20in-Blood-7a0f1a?style=for-the-badge"></a>
  </p>
  <p>
    <a href="#performance">Performance</a> ·
    <a href="#what-it-does">Features</a> ·
    <a href="#install">Install</a> ·
    <a href="#several-accounts">Accounts</a> ·
    <a href="#your-keys">Security</a> ·
    <a href="#command-line">Command line</a> ·
    <a href="#bloodbar-or-codexbar">BloodBar or CodexBar?</a>
  </p>
</div>

<img src="docs/images/menu.png" alt="Three BloodBar menus: a tile for every provider, the same with Codex open, and Claude open in the Color theme">

BloodBar shows how much of your Codex, Claude, Droid, Cursor, Copilot, Gemini and 115 other AI quotas is left, when they
reset, and what you spend. Red means one thing only: a quota is nearly used up, or will run out before it resets.

It is a rewrite of [CodexBar](https://github.com/steipete/CodexBar) in [Blood](https://blood-lang.org), made to find out how
small such an app can be.

<img src="docs/images/drops.png" alt="The menu bar icon is a drop that empties with your quota: 100, 74, 50, 25, 9 and 0 percent">

<p align="center"><em>The menu bar icon is a drop. It empties as your quota does.</em></p>

## Performance

<img src="docs/images/performance.png" alt="Bar chart. App size 8.2 MB against 114 MB, memory at rest 18 MB against 51 MB, reading Codex logs 131 ms against 939 ms. BloodBar is lower in every bar.">

Same Mac, same invented data, same local server, each app's published release: BloodBar 0.9.0 and CodexBar 0.88.3.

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
The chart icon shows it over time.

**What it costs.** Spend per day and model, from the Codex and Claude logs on your Mac, LiteLLM and Cloudflare AI Gateway.

**Several accounts.** Up to 100 more across providers, each with its own sign-in and history. An account that you aren't
looking at still shows up when it runs out early.

**Droid plans.** Which plan you are on (Pro, Plus, Max $200, Business, Enterprise), Droid Computer hours, and the limit your
company set for you.

**Notices.** When a session runs out or is back, and when a service reports an outage.

**Two themes.** Blood is neutral and red. Color gives every provider its own. Choose in **Settings → Menu Bar & Menu → Theme**.

**Made for scripts.** Everything as JSON, and `bloodbar guard` stops a job before a quota runs dry.

<br clear="right">

<img src="docs/images/charts.png" alt="A Droid plan with its computer hours, the usage history of a Claude plan, and combined spending with an activity map">

## 121 providers

<img src="docs/images/providers.png" alt="The icons of the providers that BloodBar supports">

<details>
<summary><strong>All of them by name</strong></summary>

Abacus AI · abliteration.ai · Aerostack · ai& · Aixy · Alibaba · Alibaba Token Plan · Amp · Antigravity · Atlas Cloud · Augment · AWS Bedrock · Azure OpenAI · Bifrost · Charm Hyper · Chatbox AI · Chutes · Claude · Claude Platform · ClawRouter · ClinePass · Cloudflare AI Gateway · Codebuff · CodeRabbit · Codex · Command Code · Copilot · Cosmic AI · Deepgram · DeepInfra · DeepSeek · Devin · DevPass · Doubao · Droid · ElevenLabs · Exa · fal · Fireworks · FLORA · Future AGI · Gemini · GitKraken AI · Google AI Ultra · Google Developer Program · Grok · Grok Build · Groq · Helmcode · Higgsfield · Hugging Face · IBM Bob · JetBrains AI · Kilo · Kimi Code · Kiro · Langdock · Linkup · LiteLLM · LithosAI · LLM Proxy · llmman · LongCat · Manus · Meshy · MiniMax · Mistral · Moonshot / Kimi Open Platform · Morse · Munito · Muse (muse.ai) · Muse Code · Neuralwatt · Notion AI · Nous Portal · Ollama · OpenAI · OpenCode · OpenCode Go · OpenDesign · OpenRouter · Parallel · Perplexity · Pi · Poe · Proton Lumo · Qoder · Qwen Cloud · Raycast · Replicate · Sail Research · Sakana AI · SiliconFlow · Sofya · Soniox · StepFun · sub2api · Synthetic · T3 Chat · Tavily · TinyApi · Trae CN · Tripo · TrustedRouter · TypeSafe · v0 · Venice · Vercel AI Gateway · Vertex AI · Warp · Wayfinder · Windsurf · WorkBuddy · X API · xAI · Xiaomi MiMo · xKiro · z.ai / GLM · Zed · ZenMux · ZoomMate

</details>

Most have been checked against recorded answers only. Tried with a real account: Codex, Claude, Droid, Grok, z.ai, LiteLLM,
Nous and abliteration.ai.

## Install

1. Download the ZIP from [Releases](https://github.com/edlsh/bloodbar/releases/latest) and unzip it. You need macOS 15 or later on Apple silicon.
2. Drag **BloodBar.app** into Applications and open it. It is signed with Developer ID and notarized by Apple.
3. Click the drop in the menu bar, then the gear. Choose **Add Provider…** and turn on yours.

If an item is locked, click **Allow Keychain Access…** in the menu, and macOS asks you. For the `bloodbar` command, open
**Settings → Advanced** and link it.

<details>
<summary><strong>Update</strong></summary>

In 0.6.0 and later, choose **Check for Updates…** in the menu or **Settings → General → Check**.
The private repository requires [GitHub CLI](https://cli.github.com/) in `/opt/homebrew/bin` or `/usr/local/bin`,
signed in with `gh auth login` and permission to read this repository. Click **Update** to download.
You can cancel before verification. **Restart** appears only when the download matches GitHub’s SHA-256,
the app is signed by BloodBar’s Apple team, and macOS accepts its notarization. The updater only replaces
`/Applications/BloodBar.app`. Closing Settings before restarting discards the download.

You can also run `tools/deploy.sh` in a checkout, with GitHub CLI signed in and the macOS command line tools installed. It
downloads and verifies the latest stable release, refuses downgrades, and moves the previous app to the Trash only after the
new one starts.

</details>

<details>
<summary><strong>Build it yourself</strong></summary>

You need macOS 15 or later on Apple silicon, [Blood](https://blood-lang.org) 0.0.25, Node, and the Xcode command line tools.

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

For Droid, **Source → Browser session** uses only the web sign-in, **API** uses only the key, and **Automatic** tries the key first.

Right-click a provider in the Settings sidebar to refresh the account that needs attention first, sign in, edit a key or open its
dashboard.

BloodBar keeps added accounts separate by default. Provider tools may still use a system-wide login or open a browser
already signed in to another account. Verify the identity before granting access. If the service reports matching
identities, BloodBar flags the duplicate. Close the account’s sign-in windows before removing it. Removal deletes
its BloodBar keys and private profile, not an existing profile or custom folder that you selected.

</details>

## Your keys

**No telemetry.** BloodBar talks to your providers, their status pages, and [models.dev](https://models.dev) for prices once a
day. A key goes only to its provider's address, or to the server that you entered. Your keys stay in the login Keychain, and
nothing asks for access until you click.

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
- Background reads are noninteractive. **Allow Keychain Access…** in the menu has macOS ask at once, for that one item. Only the named
  **Allow…** or **Import…** action can request an interactive read. For the CLI, use
  `bloodbar allow --provider ID --name ITEM` with an item from `bloodbar usage`.
- Private sign-ins live in `~/.config/bloodbar/accounts/`, accessible only to your Mac user. External tools decide
  how they store their own sessions. Treat the whole folder as sensitive.
- A key goes only to its provider's address, or to the server that you entered. An address from an environment variable
  counts only with a key from the environment.
- There is no telemetry. BloodBar talks to your providers, their status pages, and [models.dev](https://models.dev) for
  prices once a day.

</details>

## Command line

```sh
bloodbar usage                                       # everything that is on; add --json for scripts
bloodbar cost                                        # Codex and Claude, last 30 days
bloodbar guard --provider claude --window session --min-remaining 20 && ./long-job.sh
bloodbar account add --provider factory --name Work
bloodbar login --provider factory@Work --with web    # or save the key in Settings
bloodbar usage --provider factory@Work
bloodbar profiles                                    # available browser profiles
bloodbar help
```

**T3 Code:** `node --experimental-import-meta-resolve tools/t3-connect.mjs` adds BloodBar's figures to Usage → Limits.

## BloodBar or CodexBar?

CodexBar is the original, and it does more. Both are worth your time.

| Choose BloodBar for | Choose CodexBar for |
| --- | --- |
| A smaller app that reads logs faster | macOS 14, Intel Macs and Linux |
| Every provider's limits on one short menu | One menu bar icon per provider |
| Droid plan names, Computer hours and company limits | A desktop widget |
| Cloudflare AI Gateway spend and caps | Homebrew and automatic updates |
| | The `serve`, `cards`, `dashboard`, `sessions`, `hooks` and `plugins` commands |

## Good to know

- This is an experiment. Blood itself is pre-alpha.
- The comparison suite replays recorded answers, with exceptions listed in [`tools/compare/cases`](tools/compare/cases).
  It does not test every login method against a live service.
- Costs are estimates at list prices, not your bill.

## Development

```sh
blood test && blood lint
```

- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): the layout, how ports are compared with CodexBar, how to add a provider, and
  how memory is kept low.
- [docs/RELEASING.md](docs/RELEASING.md): the version, tag and signing workflow.
- `tools/shots.sh` redraws every picture on this page, except the icon, with the app's own code and invented figures.

## Thanks

To [Peter Steinberger](https://github.com/steipete) and CodexBar's contributors, whose work this is built on. Provider
names, icons and protocol details come from CodexBar under the MIT licence; see [THIRD_PARTY.md](THIRD_PARTY.md). BloodBar
is not affiliated with CodexBar or with any of the providers.
