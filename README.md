# BloodBar

Experimental standalone rewrite of [CodexBar](https://github.com/steipete/CodexBar) 0.88.2 (MIT) in Blood, to see how
little memory a menu bar quota app needs. macOS 15+ on Apple silicon. It never calls or changes CodexBar.

## Run

```sh
blood test && blood lint
tools/install.sh                 # builds, replaces /Applications/BloodBar.app, links ~/.local/bin/bloodbar, starts it
bloodbar help
```

Settings live in `~/.config/bloodbar/config.json` (`BLOODBAR_HOME` overrides the folder). Keys live in the login Keychain.
Ad-hoc signing makes every build a new app to macOS, so it can ask for Keychain access again after a rebuild.

## Where a provider's sign-in comes from

First what you saved in BloodBar, then the environment, then the files or Keychain items of other tools (read only, never
renewed), then a signed-in browser. A refresh never shows a Keychain prompt; only "Allow Keychain Access" in the menu or
`bloodbar allow` can.

Most providers have one fixed address. Where you can set another one, a key goes to the address you saved: any https host, or
plain http on this Mac or a private network where the provider runs there. An address from the environment counts only with
a key from the environment, so a variable cannot send a saved key or a browser's cookies elsewhere.

## Costs

The Codex and Claude cards, and Spending in the menu, add up the session logs that both tools keep on this Mac, at list
prices. Prices come from <https://models.dev/api.json>, fetched at most once a day; without it, built-in prices apply. After
the first scan only new lines are read. Totals equalled CodexBar's to the token and cent on 15 billion real tokens.

## Quotas in T3 Code

`node --experimental-import-meta-resolve tools/t3-connect.mjs` turns on a feed at `http://127.0.0.1:59744/limits` and adds it
to Usage → Limits (`--check` shows the source, `--off` removes it). The menu bar app must be running. The feed needs a
random token, of which BloodBar keeps only the SHA-256; it answers from the last refresh and holds no account names.

## Layout

- `src/host`: HTTP through the system's curl, JSON, dates, numbers.
- `src/providers`: one function per provider. `registry.blood` is generated.
- `src/app`: menu, command line, settings, sign-ins, browser cookies and local storage. `copies` runs each refresh in a
  short-lived process that reports provider by provider, so a hang or a trap costs one provider. `wiring_data.blood` and
  `looks_data.blood` are generated. `scene`, `charts`, `card`, `overview`, `history` and `meter` lay out what the menu shows
  without AppKit; `canvas` draws it with Core Graphics. Icons are 32 x 32 shapes that `swift tools/masks.swift` makes from
  `assets/icons`: loading the SVG files in the app cost 3 MB.
- `src/preview`: saves any card as a picture without opening a menu, for checking the design.
- `tools/wiring/*.json`: names, settings, pages and routes of every provider. Edit these, then run `bun tools/generate.mjs`,
  which fails when a provider has no code or no label.
- `tools/abi.mjs`: fails when a C struct would reach macOS by address, which once crashed every dialog. `package.sh` runs it.
- `tools/memory.sh`: fails when an open menu piles up memory. `package.sh` runs it.
- `tools/compare`: runs a port and CodexBar's own code on the same recorded and damaged answers. It needs
  `CODEXBAR_SOURCE` (a CodexBar 0.88.2 checkout) and `CODEXBAR_ORACLE` (the built checker). Accepted differences are
  listed with their reason in `tools/compare/cases`.

A match there means "same result as CodexBar for the same answer". It does not prove that a provider's live service still
answers that way, or that BloodBar finds your sign-in. Checked with real accounts so far: Codex, Nous, Droid, z.ai, LiteLLM
and abliteration.ai.

## Not ported

All 120 providers are ported. Missing: one icon per provider, widget, multiple accounts, updates, cost scans other than
Codex and Claude, and the `serve`, `cards`, `dashboard`, `sessions`, `hooks` and `plugins` commands.

## Memory

Measure after at least three minutes: macOS adds colour tables for the menu bar item as each screen redraws it. `plain_colors`
keeps them small. With three screens and one provider loading: 17.5 MB after five minutes.

The menu bar process does no fetching: each refresh runs in a short-lived copy that exits. `leaks` reports blocks held by
Blood's allocator cache; they level off (145 blocks, 74 KB, after three minutes of refreshing every second).
