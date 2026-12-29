# Homebrew and automatic updates

## Install with Homebrew

The repository is private, so sign in to GitHub first:

```sh
brew install gh
gh auth login
tools/homebrew.sh
```

This installs the signed app in Applications and the `bloodbar` command. The script writes a cask from the latest
release's own SHA-256 digests into a local tap on this Mac and trusts only that cask. GitHub CLI downloads the file.
No token goes into the cask, an address or an argument. Homebrew cleans its environment, so a sign-in that exists only
in `GH_TOKEN` does not work here.

If the same signed release is already in Applications, Homebrew takes it over without replacing it. An older app has to
be updated in Settings first.

The generated local tap is a snapshot, not an update source. Update from BloodBar’s **More → Check for Updates…** or opt into automatic updates below. Homebrew leaves it alone on a plain `brew upgrade` and `brew list` can show an older version. `brew upgrade --greedy` and `brew uninstall` close BloodBar without
asking, also its Settings window. `brew uninstall --zap` deletes your BloodBar settings too.

To share the cask through a private tap, commit the output of `tools/homebrew.sh cask` there as `Casks/bloodbar.rb` for
each release. Then `brew tap` with that repository's SSH address, `brew trust --cask` and `brew install --cask` work.

## Automatic updates

**Settings → General → Automatic updates** is off at first. In `config.json` it is `updates`.

| Choice | `updates` | What happens |
|---|---|---|
| Off | `off` | BloodBar looks only when you click **Check** |
| Check daily | `check` | The menu's **More** list says **Update to X…** You install it in Settings |
| Install when idle | `install` | BloodBar downloads and verifies the update, then restarts in a quiet moment |

The checks need GitHub CLI signed in, and Apple's Command Line Tools for the verification. They pause in Low Power Mode
and when the Mac is hot. A failed one is tried again after six hours, and Settings shows why it failed.

A quiet moment means all of this:

- the menu was not used for ten minutes;
- no refresh, notification or Keychain request is running;
- the Settings window is closed. The update holds that window's lock, so it cannot open halfway either;
- no `settings`, `login` or `allow` command is running;
- the installed app is still the version that is running.

Otherwise the update waits and is verified again before the next try. The digest, Developer ID team, bundle,
version, processor and notarization checks are the ones of the manual update. The two apps change places in one step.
If the new one does not start, the old one returns and BloodBar does not try that version by itself again. After a
success the old app is in the Trash. Settings and Keychain items are not touched.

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

An update is refused when its `LSMinimumSystemVersion` is newer than this macOS. The cask asks for macOS 14.4 when the
release has both files, and for macOS 15 on Apple silicon when it has only the first.
