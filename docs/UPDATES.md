# Homebrew and automatic updates

## Install with Homebrew

```sh
brew install --cask edlsh/tap/bloodbar
```

This installs the signed app in Applications and the `bloodbar` command. The full name makes Homebrew trust only this
cask, not everything in the [tap](https://github.com/edlsh/homebrew-tap).

If BloodBar is already in Applications, add `--adopt` and Homebrew takes it over. Update it first, so that it is the same version.

BloodBar updates itself, as described below. A plain `brew upgrade` updates it too when the app is older than the cask, and
leaves it alone when it is not. `brew upgrade` and `brew uninstall` close BloodBar without asking, also its Settings window.
`brew uninstall --zap` deletes your BloodBar settings too.

Each release writes the cask with its own SHA-256 digests. See [Release BloodBar](RELEASING.md#homebrew).

## Automatic updates

The choice is **Settings → General → Automatic updates**. In `config.json` it is `updates`.

| Choice | `updates` | What happens |
|---|---|---|
| Install when idle | `install` | BloodBar downloads and verifies the update, then restarts in a quiet moment |
| Check daily | `check` | The menu tells you about a new version. You install it with a click |
| Off | `off` | BloodBar looks only when you click **Check Now** |

Without a saved choice it is **Install when idle**. A saved choice stays, also after **Reset all settings**, and an unknown
word counts as **Off**. When the settings file cannot be read, a reset turns updates off. Versions up to 0.10.0 saved `off`
together with any other setting, so an older `config.json` can say `off` without you having chosen it.

Only `/Applications/BloodBar.app` looks for updates by itself. Development builds, previews, the command line, Linux and an
app that runs with `BLOODBAR_HOME` do not.

The checks need no GitHub account. They ask GitHub without a sign-in, which it allows 60 times an hour per network address.
The verification needs Apple's Command Line Tools. Checks pause in Low Power Mode and when the Mac is hot. A failed one is
tried again after six hours, and Settings shows why it failed. An account that may not change Applications gets that reason
before anything is downloaded.

Checks and downloads go through [your proxy](../README.md#behind-a-proxy) if there is one. BloodBar doesn't look for updates when it
can't read which proxy to use.

## What the menu says

The bottom line of the menu stays as it is until there is something to say.

| Text | Meaning |
|---|---|
| **Update to X** | A click starts the update right inside the menu without closing it or opening Settings. Without a click, **Install when idle** waits for a quiet moment |
| **Checking…** | BloodBar is checking for a release inside the menu with a sweeping crimson progress pill |
| **Updating… / Updating N%** | The drop and progress pill fill live inside the menu as the download runs, then show **Verifying…** and **Restarting…** |
| **Update waiting** | You clicked, but Settings, the spending window, a sign-in or a Keychain request is open. BloodBar installs once it is closed |
| **Up to date** | Shown inside the menu after a manual check finds no newer release |
| **Updated to X** | Shown until you have opened the menu once |
| **Update failed** | A click retries the update right inside the menu without opening Settings |
| **Update check failed** | Checks that used to work have failed for three days, or a manual check failed. A click checks again inside the menu |

A Mac on which automatic checks never worked, for example behind a firewall, shows that only in Settings. **More** has the same
commands (**Check for Updates**, **Update to X**, **Retry Update**), and every one of them stays inside the menu instead of opening Settings.

If something else replaced the app after your click, the top of the menu asks you to quit BloodBar and open it again.

## When it is installed

A quiet moment means all of this:

- the menu was not used for ten minutes;
- no refresh, notification or Keychain request is running;
- the Settings window is closed. The update holds that window's lock, so it cannot open halfway either;
- no `settings`, `login` or `allow` command is running;
- the installed app is still the version that is running.

Otherwise the update waits and is verified again before the next try. A click skips only the ten minutes. The digest,
Developer ID team, bundle, version, processor and notarization checks are the ones of the manual update. The two apps change
places in one step. If the new one does not start, the old one returns and BloodBar does not try that version by itself
again, wherever you started the update. After a success the old app is in the Trash. Settings and Keychain items are not
touched.

In Settings, one click on **Update** does the same. It waits with the restart while you type or sign in there.

The state is in `automatic-update.json` in the settings folder. It has no secrets.

## Files of a release

| Mac | File |
|---|---|
| Apple silicon | `BloodBar-VERSION-macos-arm64.zip` |
| Intel | `BloodBar-VERSION-macos-x86_64.zip` |

Updaters before this one know only the first name, so it must not change. The updater, `deploy.sh` and `verify-app.sh`
use the Mac's own processor, also under Rosetta. To verify the other file on a build machine, name its processor:

```sh
tools/verify-app.sh path/to/BloodBar.app VERSION x86_64
```

An update is refused when its `LSMinimumSystemVersion` is newer than this macOS. A cask can only ask for a
major version, so Homebrew also installs on macOS 14.0 to 14.3, where macOS then refuses to open the app.
