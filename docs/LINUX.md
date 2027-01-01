# BloodBar for Linux

The CLI and providers are compiled from the same Blood source as the Mac app. The desktop is a GTK 3 window with a tray menu on systems with an AppIndicator host. If the panel has no tray, the window works on its own. The desktop uses the CLI to ask up to six providers at once. It shows quotas, resets, spending and alerts, and can turn providers on and off, save keys and add accounts.

A quota that will run out before its reset says when, such as "Runs out in 1h, 3h early". **Details** below a provider has its plan, further limits and other figures of the service, and the reason when a check failed. **Copy Summary** puts all quotas on the clipboard as text. Both leave out the email address, organization, account and workspace that a service reports for the sign-in, by the same rule as the [redacted dashboard](HEADLESS.md). The reason for a failed check is only in Details. Email addresses in it lose their names, but a workspace that a service names in its own words stays, and so can the start of an address at the place where a long message was cut off. Other names that a service lists with its figures stay, such as those of keys, projects or gateways, Muse's team or Amp's workspaces. So do the names that you gave added accounts. Look at the text before you share it. The window itself also lists the accounts of claude-swap and tcr by the names these programs use, which can be email addresses.

**Charts** below a provider shows how its quotas were used, what each day cost, and the service's own charts. The history builds up while the window or its tray icon runs. Point at a chart to see the figures of one place.

**Small Window** in the tray menu opens a small window with the quotas of all providers. Some panels also open it with a middle click on the icon. Escape closes it.

**Show quotas in the tray icon** under Settings, General draws the first two quotas of the first provider as two bars in the tray icon. A bar is red when the quota runs low or ends early, and grey when the last check of the provider failed or its figures are older than 30 minutes. The text beside the icon keeps the last figure for 30 minutes and is “–” after that. This is off until you turn it on, and needs `python3-gi-cairo`.

## Install on Ubuntu 24.04

Choose the Linux tarball for your machine: `arm64` for aarch64, `x86_64` for amd64. Check it with `sha256sum -c BloodBar-<version>-linux-<arch>.tar.gz.sha256` in the directory containing both downloads. Extract the archive, install the packages below and run `bash BloodBar/install.sh`. It changes nothing when the program can't run on your system. Otherwise it copies the program under your XDG data folder, creates a desktop launcher and links `~/.local/bin/bloodbar`. Add that directory to your PATH. `bloodbar menu` opens the window.

```sh
sudo apt install curl ca-certificates libsecret-1-0 python3 sqlite3
# For the desktop:
sudo apt install python3-gi python3-gi-cairo gir1.2-gtk-3.0 librsvg2-common gir1.2-ayatanaappindicator3-0.1
```

**Settings** opens with the general ones: how often to refresh, or only by hand, whether percentages show what is left or used, extra usage, service incidents and notifications. Pick a provider to turn it on or off, to save its keys, or to move it up or down. The first one is also the figure in the tray.

**Hide personal information** leaves out emails, names and organizations in the window, the tray, notices and the summary, for example while you share your screen. Added accounts then have numbers, and errors are shortened. It does not cover the command line, which also means the terminal that a sign-in opens, nor what you type yourself. It is off until you turn it on.

**Notify when a quota is running low** warns once for each percentage that you choose, for sessions and for longer windows. It is off until you turn it on. After that, each provider's page has a choice for its own percentages or none. The percentages always mean what is left. BloodBar checks them at each refresh, so its window or tray icon has to be running. Whether a notice makes a sound is up to your desktop.

For a terminal-only install:

```sh
bloodbar providers --json
bloodbar enable --provider openrouter
bloodbar usage --provider openrouter
```

**Sign In…** on a provider's page runs the provider's own tool in a terminal, such as `claude auth login`. **Sign Out…** is there for Codex and Claude, and asks first. For an added account both use only that account's folder. Its tool can open a browser, but that browser most likely starts with an empty profile, because the tool's home folder is the account's own. BloodBar does not tell the tool the way to your D-Bus session, where the keyring has the main account's sign-in. If no browser opens, use the address that the tool prints, if it prints one. BloodBar checks again when the tool is done. In a terminal, `bloodbar login --provider claude` and `bloodbar logout --provider claude` do the same.

You can also use a supported environment variable. To save a key, the desktop session needs a running Secret Service with an unlocked default collection (for example, GNOME Keyring). Use the Settings field or pipe a key to `bloodbar key set --provider openrouter --name OPENROUTER_API_KEY` on standard input. A background read won't unlock the collection. There is no fallback to plaintext files. Configuration and usage reports are in `~/.config/bloodbar` unless you set `BLOODBAR_HOME`.

BloodBar uses [the proxy](../README.md#behind-a-proxy) in `https_proxy` or `all_proxy`. The desktop's own proxy settings don't count, and the window has no field for it. When you start BloodBar from the launcher and it doesn't get these variables, write `"proxy": "http://proxy.example:8080"` in `config.json`.

The list of providers is shared; sign-in support differs. Linux does not read Mac Keychain items or Chromium cookies. For Grok Build (Cursor), BloodBar uses the sign-in of the app, or else the one of `cursor-agent login`, in `$XDG_CONFIG_HOME` or `~/.config`. It only reads them. Providers that rely on a Mac-only app or a browser session may require an explicit API key, an exported session, or a provider CLI. No Mac updater, WidgetKit extension or macOS login controls run on Linux. Close the desktop and repeat the installer to update.

## Alpine and other musl systems

Choose the archive with `linux-musl` in its name. Its program is one static file that needs no C library of the system. Install it as above, after `apk add bash curl python3 sqlite`. Plugins need Node 22 or newer.

This build cannot save keys, because the desktop keyring's library cannot be part of a static program. Set a provider's environment variable or use the sign-in of its own tool. `bloodbar key set` names the variable and never writes the key to a file. Added accounts of providers that need a key do not work in this build.

## Omarchy

BloodBar has a panel for the bar of Omarchy 4. Install it with `bash BloodBar/install.sh --omarchy`, then turn it on with `omarchy plugin enable edlsh.bloodbar`. The installer copies the panel to `~/.config/omarchy/plugins/edlsh.bloodbar` and changes none of Omarchy's own settings.

The bar shows what is left for the first two providers in your order, and how many more there are. A figure is red when one of the provider's quotas runs low or ends early, and “–” when it is older than 30 minutes. The panel also says when a check failed and how old its figures are. A click opens all quotas with their reset times. A middle click checks again. In the panel, R also checks again and Escape closes it. The panel only shows what BloodBar's window knows and never asks a provider itself, so BloodBar has to run; **Start BloodBar** in the panel starts it, and so does **Start at login** below.

In the widget's entry in `~/.config/omarchy/shell.json`, `providers` sets how many providers the bar shows (0 for all) and `program` is the path of another `bloodbar`. Remove the panel with `omarchy plugin remove edlsh.bloodbar`.

## Start at login

This is off until you turn on **Start at login** under Settings, General. BloodBar then writes `~/.config/autostart/sh.edl.bloodbar.desktop` and starts in the tray after each login, without opening its window. Turning it off removes the file. If the file has a command of your own, BloodBar leaves it alone and says so. After you moved BloodBar, turn the switch on again. On a desktop without a tray, open BloodBar like any other app to see the window.

## Control from scripts

While BloodBar runs, a script or a panel of the same user can ask it:

| Command | What it does |
| --- | --- |
| `bloodbar window figures` | Prints what the window knows as JSON. It asks no provider. |
| `bloodbar window refresh` | Starts a check of all providers, as the timer does. It never pays again for an answer that costs money. |
| `bloodbar window quit` | Ends BloodBar. |
| `bloodbar window background` | Starts BloodBar in the tray, if it does not run yet. |
| `bloodbar window small` | Opens the small window, and starts BloodBar if it does not run yet. |

The first three end with an error when BloodBar does not run. They go through your own D-Bus session, which other users of the computer cannot reach. No port is opened.

`figures` has `version` (now 1), `busy` during a check, `failed` when BloodBar itself could not check, `text` with the summary, `spending` in dollars with `today`, `week`, `month` and, if these leave requests out, `missing` with how many for each, and, if a provider's figures do not reach up to now, `behind` with the number of days that they leave open (1 when it is only today; a sum of 0 then says nothing), and `providers` in your order. Each provider has `id`, `name`, `icon` (the name of its file in the `icons` folder beside the program), `figure` (its most important one), `summary` (the same, or “–” when it is old), `note` (what is wrong), `at` (when the figures were checked), `seen` (when they were noted, or 0 if that was during the check), `old` (older than 30 minutes), `kept` (from before a check that failed) and `quotas` with `label`, `used` and `percent` (as the window shows it) from 0 to 100, `figure`, `reset`, `resetsAt`, `warn` and `forecast`. Times are milliseconds since 1970. The figures do not say who is signed in, but have the names that you gave added accounts. While personal information is hidden, only `id` still has them, because commands need it. Ignore fields that you do not know.

## Build

Use Blood 0.0.30 for the host architecture, Clang 18+ on Linux arm64 (Clang 16+ on Linux x86-64), Node 22+ with npm, `libsecret-1-dev` and the runtime packages above. `blood build -o build/bloodbar` builds the CLI. To test the desktop, install `libglib2.0-bin libsecret-tools gnome-keyring xvfb xauth dbus-x11 jq` and run `tools/ci/linux.sh`. It runs in a private D-Bus session with a temporary home, a disposable keyring and a virtual display, then writes the tarball and its checksum in `build/`. `linux/omarchy/check.sh` tests the Omarchy panel in Qt with stand-ins for Omarchy's shell; on Ubuntu it needs `qt6-declarative-dev-tools qml6-module-qttest qml6-module-qtquick qml6-module-qtquick-window qml6-module-qtqml-workerscript libqt6svg6`. `tools/ci/musl.sh` builds the static program for musl systems and needs `musl-tools`; `tools/ci/alpine.sh ARCHIVE` tries it inside Alpine.
