# The desktop widget

The widget shows the quotas that need attention first: three in the small size, four in the medium one. A quota that is nearly used up, or that ends before its reset, is red and has a sign. Add it from the widget gallery of macOS under BloodBar.

## How the figures get there

1. After a refresh or a change of settings, the menu app starts `BloodBar widget-sync`, a short-lived copy of itself. The settings window starts one too as soon as **Hide personal information** changes, because the menu can take half a minute to notice. The copies take turns, and each reads the settings when its turn comes, so an older one cannot bring back names that were just hidden.
2. That copy loads `Contents/PlugIns/BloodBarWidgetSync.bundle`, writes `widget.json` and `figures.json` to the App Group folder, and asks macOS to redraw the widget if something visible changed. Only this copy loads Swift and WidgetKit; the menu app stays as it was.
3. `Contents/PlugIns/BloodBarWidget.appex` reads `widget.json`. It runs in the sandbox, has no network access and cannot reach BloodBar's own folder.

macOS limits how often a widget is redrawn, so a new time of checking alone does not ask for it. The widget reads the file again every 30 minutes by itself. It also redraws when a quota resets (the old figure becomes "–") and when the figures are two hours old (they turn pale, with the time of the check).

## What is shared

There are two files. Both are readable by the user only.

**`widget.json`** is for the widget with the most urgent quotas. `src/app/widget.blood` writes, for up to four accounts: the provider's short name, the name the user gave an added account (or "Account 2" while **Hide personal information** is on), BloodBar's own label for the window, the percentage, whether it needs attention, the reset and the time of the check. `widget/sample.json` is a complete example.

**`figures.json`** is the base for widgets that show one provider or a chart; no widget reads it yet. `src/app/widget_figures.blood` writes every account that is on, in menu order, with up to eight quotas each. Besides the same facts as above it has an ID of the account, such as `claude@30d071d20d62`, the length of each window, up to 60 points of how the current window was used, and the peaks of up to 30 windows before it. `widget/figures.json` is a complete example. The file has at most 256 KB. When that is not enough, the histories of the last accounts go first, and then whole accounts, which `more` counts.

macOS keeps the ID of the account that a widget is set to, so the ID never has the account's name in it. It comes from the provider and the name alone. It stays the same when names are hidden or shown, and when other accounts are added, moved or removed. Someone who can guess the name can check the guess.

The two are separate so that a widget and an app of different versions get along: an older widget still finds its four lines in `widget.json`, and a newer one that finds no `figures.json` says that it waits for BloodBar. New keys must be optional, because each version ignores those it does not know and refuses a file that lacks one it needs.

Email addresses, organizations, account IDs, keys, balances, error messages and titles that came from a service are never in either file. A title that a service or a person wrote is not in `figures.json` either. When an account has main windows, a further quota with such a title is left out. When it has none, the quota is there under a neutral name, and several of them have numbers: "Monthly", "Monthly 2". The quota that `widget.json` shows for an account is always in `figures.json` too. A copy that runs with `BLOODBAR_HOME` shares nothing.

## Signing

The App Group is `<team ID>.sh.edl.bloodbar`. Apple documents that a group that starts with the signing team's ID [needs no provisioning profile and no registration](https://developer.apple.com/documentation/xcode/accessing-app-group-containers) on macOS, and that macOS 15 and later then [do not ask the user](https://developer.apple.com/forums/thread/721701). Nothing has to be set up on the developer website.

Without a profile, macOS clears the process's "entitlements validated" flag. That matters for the data protection keychain, which BloodBar does not use. If it ever does, embed a Developer ID profile with the App Groups capability first.

Each part takes the group from its own signature. A development build has none, so it does not touch the shared folder and its widget says that it needs a signed release.

`tools/widget.sh` does the rest:

| Command | Use |
| --- | --- |
| `build APP ARCH VERSION BUILD` | Builds both parts into APP for `arm64` or `x86_64` and macOS 14.4. Needs only the Command Line Tools. Sign APP afterwards. |
| `sign APP IDENTITY TEAM` | Signs both parts and then APP with the hardened runtime and a timestamp, and runs `verify`. |
| `verify APP TEAM` | Fails unless all three have the team's Developer ID, exactly the expected entitlements, and the same version, processor and oldest macOS. |
| `test` | Tests the shared copy. |
| `preview DIR` | Draws every state, light and dark, from `widget/sample.json`. Installs and reads nothing. |

### Where the release calls it

- `tools/package.sh`, after it writes the app's `Info.plist` and before `codesign`: `tools/widget.sh build "$app" "$arch" "$version" "$build"`
- `tools/ci/sign.sh`, in place of the `codesign --force --sign` line: `tools/widget.sh sign "$app" "$identity" "$APPLE_TEAM_ID"`. A later `codesign --force` on the app without `--entitlements` would remove the App Group; `verify` catches that.
- `tools/ci/check.sh`: `tools/widget.sh test`

## Check on a signed release

These need a Developer ID and a real desktop, so no test covers them:

1. Install the signed app, open it, and add both sizes from the gallery. The figures match the menu, and macOS asks for no permission.
2. Refresh after some use. The widget follows.
3. Quit BloodBar for two hours. The widget turns pale and shows the time of the check.
4. Update from the previous release. Saved sign-ins still work without a Keychain question.
5. Do step 1 on macOS 14.4 and on an Intel Mac.
