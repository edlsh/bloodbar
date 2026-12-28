<div align="center">
  <img src="docs/images/icon.png" alt="BloodBar icon: two quota bars, the lower one dripping" width="160" height="160">
  <h1>BloodBar</h1>
  <p><strong>See your AI quotas, reset times and spending in the macOS menu bar.</strong></p>
  <p>
    <img alt="macOS 15 or later" src="https://img.shields.io/badge/macOS-15%2B-111?style=flat-square&logo=apple">
    <img alt="Apple silicon" src="https://img.shields.io/badge/Apple%20silicon-arm64-111?style=flat-square">
    <img alt="121 providers" src="https://img.shields.io/badge/providers-121-a3162b?style=flat-square">
    <img alt="Written in Blood" src="https://img.shields.io/badge/written%20in-Blood-a3162b?style=flat-square">
  </p>
</div>

<img src="docs/images/menu.png" alt="Three BloodBar menus: a tile for every provider, the same with Codex open, and Claude open in the Color theme">

BloodBar shows how much of your Codex, Claude, Droid, Cursor, Copilot, Gemini and 115 other AI quotas is left, when they
reset, and what you spend. It is a rewrite of [CodexBar](https://github.com/steipete/CodexBar) in
[Blood](https://blood-lang.org), made to find out how small such an app can be.

On one Mac with three screens, the menu process used about **20–31 MiB at rest** with nine providers enabled.
The settings window, refresh worker and optional T3 Code feed run separately. They aren't included in that figure.

## What it does

- **Overview:** a tile for every provider with all its limits. Click one to open it, click again to close it. Red means that a quota is nearly used up or runs out before its reset.
- **Pace:** a mark on each bar shows where even use would be, and a line says when you will run out at this speed. The chart icon shows it over time.
- **Fast refresh:** providers are asked at the same time, and each one’s figures show as soon as they arrive.
- **Two themes:** Blood is neutral and red. Color gives every provider its own colour. Choose in **Settings → Menu Bar & Menu → Theme**.
- **Several accounts:** up to 100 additional accounts across providers, with separate sign-ins and usage history. Switch accounts in the provider’s open tile.
- **Costs:** spend per day and model, from the Codex and Claude logs on your Mac, LiteLLM and Cloudflare AI Gateway.
- **Droid plans:** which plan you are on (Pro, Plus, Max $200, Business, Enterprise), Droid Computer hours, and the limit
  your company set for you.
- **Notices:** when a session runs out or is back, and when a service reports an outage.
- **Your settings, properly:** a native window with search, a switch for every provider, and drag to reorder.
- **For scripts:** everything as JSON, and `bloodbar guard` to stop a job before a quota runs dry.

<img src="docs/images/charts.png" alt="A Droid plan with its computer hours, the usage history of a Claude plan, and combined spending with an activity map">

## Install

Download the Apple silicon ZIP from [Releases](https://github.com/edlsh/bloodbar/releases/latest), unzip it and drag
**BloodBar.app** into Applications. Releases are signed with Developer ID and notarized by Apple. For the command line,
open **Settings → Advanced** and link the CLI.

With GitHub CLI already signed in and the macOS command line tools installed, you can also run
`tools/deploy.sh` in this checkout. It downloads and verifies the latest stable release, refuses
downgrades and moves the previous app to the Trash only after the new one starts.

### Update from BloodBar

In 0.6.0 and later, choose **Check for Updates…** in the menu or **Settings → General → Check**.
The private repository requires [GitHub CLI](https://cli.github.com/) in `/opt/homebrew/bin` or `/usr/local/bin`,
signed in with `gh auth login` and permission to read this repository. Click **Update** to download.
You can cancel before verification. **Restart** appears only when the download matches GitHub’s SHA-256,
the app is signed by BloodBar’s Apple team, and macOS accepts its notarization. The updater only replaces
`/Applications/BloodBar.app`. Closing Settings before restarting discards the download.

### Build locally for development

You need macOS 15 or later on Apple silicon, [Blood](https://blood-lang.org) 0.0.25, Node, and the Xcode command line tools.

```sh
git clone https://github.com/edlsh/bloodbar && cd bloodbar
tools/install.sh
```

This builds the app, puts it in `/Applications`, links the `bloodbar` command into `~/.local/bin` and starts it. Then open
**Settings** from the menu, choose **Add Provider…** in the list and turn on yours. If an item is locked, use **Settings → Advanced → Keychain Access**.

> [!NOTE]
> The local build uses an ad-hoc signature. macOS may ask again after an update. BloodBar never starts a batch of prompts.

## Several accounts

<img src="docs/images/settings.png" alt="The settings window with the two accounts of Droid">

Right-click a provider in the Settings sidebar to refresh the account that needs attention first, sign in,
edit a key or open its dashboard. A locked Keychain item has its own named action; opening the menu
doesn’t ask for access.

1. Choose **Add Account…** from a provider’s menu, or click **+** beside the accounts in **Settings → Droid**.
2. Enter a name such as *Work* and click **Add**. Settings opens **Sign-in** for that account.
3. Pick a method below. For Droid, **Source → Browser session** uses only the web sign-in, **API** uses only the key, and
   **Automatic** tries the key first. Check the account and plan after signing in.

| Method | How it works |
| --- | --- |
| Sign in on the web | On a second account, **Sign In…** opens a private profile in a supported Chromium browser. You can instead select an existing **Browser profile**. |
| Key or pasted session | Save the second account’s own key or header in its secure field. Never put a key in a command argument. |
| Command line tool | **Sign In…** starts the installed provider tool in Terminal with a separate home for an added account. To reuse an existing sign-in instead, set **Options → Sign-in folder**. |
| Desktop app | Cursor, Windsurf, Devin and Kimi can open with a separate data directory. Some app versions may ignore profile switches. |
| Status line | For Claude or Antigravity, select **Source → Status line** and configure the agent to run the command shown for that account. |
| GitHub Copilot | Save a GitHub token, or supply your OAuth app's client ID with device flow enabled. The browser session for budgets is separate. |

A provider with several accounts has one tile. Open it and use the button at the right to choose an account. The tile shows the account you chose last, and any other one that runs out early. Switching accounts doesn’t change your menu bar order or stop the others from refreshing.

BloodBar keeps added accounts separate by default. Provider tools may still use a system-wide login or open a browser
already signed in to another account. Verify the identity before granting access. If the service reports matching
identities, BloodBar flags the duplicate. Close the account’s sign-in windows before removing it. Removal deletes
its BloodBar keys and private profile, not an existing profile or custom folder that you selected.

## Your keys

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

## Command line

```sh
bloodbar usage                                   # everything that is on; add --json for scripts
bloodbar cost                                    # Codex and Claude, last 30 days
bloodbar guard --provider claude --window session --min-remaining 20 && ./long-job.sh
bloodbar account add --provider factory --name Work
bloodbar login --provider factory@Work --with web   # or save the key in Settings
bloodbar usage --provider factory@Work
bloodbar profiles                                 # available browser profiles
bloodbar help
```

**T3 Code:** `node --experimental-import-meta-resolve tools/t3-connect.mjs` adds BloodBar's figures to Usage → Limits.

## Good to know

- This is an experiment. Blood itself is pre-alpha.
- The comparison suite replays recorded answers, with exceptions listed in [`tools/compare/cases`](tools/compare/cases).
  It does not test every login method against a live service. Most providers have not
  been tried with a real account yet. Checked live: Codex, Claude, Droid, Grok, z.ai, LiteLLM, Nous and abliteration.ai.
- Costs are estimates at list prices, not your bill.
- Not here (yet): a widget, one icon per provider, automatic updates, and CodexBar's `serve`, `cards`, `dashboard`,
  `sessions`, `hooks` and `plugins` commands.

<details>
<summary><strong>All 121 providers</strong></summary>

Abacus AI · abliteration.ai · Aerostack · ai& · Aixy · Alibaba · Alibaba Token Plan · Amp · Antigravity · Atlas Cloud · Augment · AWS Bedrock · Azure OpenAI · Bifrost · Charm Hyper · Chatbox AI · Chutes · Claude · Claude Platform · ClawRouter · ClinePass · Cloudflare AI Gateway · Codebuff · CodeRabbit · Codex · Command Code · Copilot · Cosmic AI · Deepgram · DeepInfra · DeepSeek · Devin · DevPass · Doubao · Droid · ElevenLabs · Exa · fal · Fireworks · FLORA · Future AGI · Gemini · GitKraken AI · Google AI Ultra · Google Developer Program · Grok · Grok Build · Groq · Helmcode · Higgsfield · Hugging Face · IBM Bob · JetBrains AI · Kilo · Kimi Code · Kiro · Langdock · Linkup · LiteLLM · LithosAI · LLM Proxy · llmman · LongCat · Manus · Meshy · MiniMax · Mistral · Moonshot / Kimi Open Platform · Morse · Munito · Muse (muse.ai) · Muse Code · Neuralwatt · Notion AI · Nous Portal · Ollama · OpenAI · OpenCode · OpenCode Go · OpenDesign · OpenRouter · Parallel · Perplexity · Pi · Poe · Proton Lumo · Qoder · Qwen Cloud · Raycast · Replicate · Sail Research · Sakana AI · SiliconFlow · Sofya · Soniox · StepFun · sub2api · Synthetic · T3 Chat · Tavily · TinyApi · Trae CN · Tripo · TrustedRouter · TypeSafe · v0 · Venice · Vercel AI Gateway · Vertex AI · Warp · Wayfinder · Windsurf · WorkBuddy · X API · xAI · Xiaomi MiMo · xKiro · z.ai / GLM · Zed · ZenMux · ZoomMate

</details>

## Development

See [Releasing BloodBar](docs/RELEASING.md) for the version, tag and signing workflow.

`blood test` runs the tests. [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) explains the layout, how ports are compared with
CodexBar, how to add a provider, and how memory is kept low.

## Thanks

To [Peter Steinberger](https://github.com/steipete) and CodexBar's contributors, whose work this is built on. Provider
names, icons and protocol details come from CodexBar under the MIT licence; see [THIRD_PARTY.md](THIRD_PARTY.md). BloodBar
is not affiliated with CodexBar or with any of the providers.
