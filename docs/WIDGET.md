# The desktop widgets

Add them from the widget gallery of macOS under BloodBar.

| Widget | Shows | Sizes |
| --- | --- | --- |
| Quotas | The quotas that need attention first: three, four or twelve | Small, medium, large |
| One Account | All quotas of the provider or account that you choose | Small, medium, large |
| All Accounts | Every account of one provider, the most urgent first | Medium, large |
| Switcher | One account at a time, with arrows to the others | Small, medium, large |
| Burn-Down | How one quota was used since its start, an even pace, and where the present speed leads | Medium |
| Two Burn-Downs | The same for the short and the long quota of one account | Medium |
| History | The highest use of one quota in each of up to 30 windows that are over, and in the present one. Or what an account used on each of the last days, in tokens or money | Medium, large |
| Amount | One balance or cost as a number, only while you allow it | Small |

A quota that is nearly used up, or that ends before its reset, is red and has a sign. Where a quota leads is decided by the app, as for the menu, and not by the widget. While it is too early to say, Burn-Down says "Just started" and draws no line ahead. While checks fail, the forecast stays what it was at the time of the figure, and it goes once the moment it names has passed. A quota that a longer one blocks has no course, and History shows what it used itself. History always shows what was used, also when the menu shows what is left. To choose an account, a provider or a quota, right-click the widget and select the edit command. Until then it shows the first one in the menu. An account that you turn off is not replaced by another one: the widget says that it is off. When BloodBar has so many accounts that some have no room in the shared file, it says "Not in the list" instead.

## How the figures get there

1. After a refresh or a change of settings, the menu app starts `BloodBar widget-sync`, a short-lived copy of itself. The settings window starts one too as soon as **Hide personal information** or **Amounts in widgets** changes, because the menu can take half a minute to notice. The copies take turns, and each reads the settings when its turn comes, so an older one cannot bring back names or amounts that were just hidden.
2. That copy loads `Contents/PlugIns/BloodBarWidgetSync.bundle`, writes `widget.json` and `figures.json` to the App Group folder, and asks macOS for a redraw when something visible changed. Only this copy loads Swift and WidgetKit; the menu app stays as it was.
3. `Contents/PlugIns/BloodBarWidget.appex` reads them. It runs in the sandbox, has no network access and cannot reach BloodBar's own folder.

macOS limits how often a widget is redrawn, so a new time of checking alone does not ask for it. The copy asks macOS which widgets are on the desktop and what each is set to, and redraws only the kinds that have one that would look different now. macOS redraws all widgets of a kind together. When macOS does not say what a widget is set to, or nothing is chosen yet, that kind is redrawn after every visible change, and when it lists no widgets, all kinds are. The widget reads the file again every 30 minutes by itself. It also redraws when a quota resets (the old figure becomes "–") and when a figure is two hours old (it turns pale, with the time of the oldest one below).

## What is shared

There are two files. Both are readable by the user only. The Switcher keeps the ID of the account that it shows in a third one, `page.txt`; all Switchers show the same.

**`widget.json`** is for the small and medium widget with the most urgent quotas. `src/app/widget.blood` writes, for up to four accounts: the provider's short name, the name the user gave an added account (or "Account 2" while **Hide personal information** is on), BloodBar's own label for the window, the percentage, whether it needs attention, the reset and when the figures were noted. `widget/sample.json` is a complete example.

**`figures.json`** is for all others. `src/app/widget_figures.blood` writes every account that is on, in menu order, with up to eight quotas each. Besides the same facts as above it has an ID of the account that has a fingerprint instead of the name of an added one, such as `claude@30d071d20d62`, the length of each window, where its speed leads, which longer window blocks it and what it used itself, up to 60 points of how the current window was used, and the peaks of up to 30 windows before it. `widget/figures.json` is a complete example. The file has at most 256 KB. When that is not enough, the histories of the last accounts go first, and then whole accounts, which `more` counts.

macOS keeps the ID of the account that a widget is set to, so the ID never has the account's name in it. It comes from the provider and the name alone. It stays the same when names are hidden or shown, and when other accounts are added, moved or removed. Someone who can guess the name can check the guess.

The two are separate so that a widget and an app of different versions get along: an older widget still finds its four lines in `widget.json`, and a newer one that finds no `figures.json` says that it waits for BloodBar. When an update or a step back leaves a file with another `version`, the widget says so until the next copy replaces it. New keys (the last ones are `emptyAt` and `end`, where a quota leads when working days count) must be optional, because each version ignores those it does not know and refuses a file that lacks one it needs.

Email addresses, organizations, account IDs, keys, error messages and titles that came from a service are never in either file. A title that a service or a person wrote is not in `figures.json` either. When an account has main windows, a further quota with such a title is left out. When it has none, the quota is there under a neutral name, and several of them have numbers: "Monthly", "Monthly 2". The quota that `widget.json` shows for an account is always in `figures.json` too. Limits of single Claude models keep their name when it is only a well-known family and a version, such as "Opus 5". For Antigravity, a model family that was never used is left out while another one is in use, as in the menu; when the figures come from `agy` itself, every family is there. A copy that runs with `BLOODBAR_HOME` shares nothing.

### The use of each day

Accounts with session logs or a daily report of their provider also have one bar for each day, in percent of the highest day, and that day's use in words. The chart needs no quota, so an account that is signed out can have it too. A day of which something is missing has an outline: requests that never finished, requests without a known price while the chart shows money, or logs that were not all read yet. A day without any cost and without such requests was free. A day of which nothing is known has a circle and is never shown as zero. When a report has months or other labels instead of days, there is no chart. In a full file the days go together with the histories.

### Amounts of money

Balances and costs are in neither file until the user turns on **Amounts in widgets** under General in the settings (`widgetAmounts` in `config.json`). Then `figures.json` also has, for each account that reports them: the balance, what today and the last days cost, and whether these costs are only session logs added up at list prices. They are finished texts, such as "$42.18", without names of models or projects. When a cost leaves out requests that have no known price or never finished, it is "over $42.18", and "Not known" when it leaves out all of them. The same goes for logs that were not all read yet, whose title is "Last 30 days so far". The balance is the one that the menu bar can show. An account that is signed out keeps the costs from its logs, with the time when they were read. Without a balance or cost the widget says that the provider does not report it, and never when it is only not known now. Turning the switch off removes them at once. The use of each day is then in tokens, and in money while the switch is on. When the new `figures.json` cannot be written then, the old one is deleted. `widget.json` never has any.

## Choices

macOS has to know what a widget lets you choose before it starts the widget. Only full Xcode has the program that writes this, `appintentsmetadataprocessor`. With the Command Line Tools alone, `build` says so and leaves it out. The checks on GitHub fail without it, and so do `sign` and `verify`, so a release always has it.

## Signing

The App Group is `<team ID>.sh.edl.bloodbar`. Apple documents that a group that starts with the signing team's ID [needs no provisioning profile and no registration](https://developer.apple.com/documentation/xcode/accessing-app-group-containers) on macOS, and that macOS 15 and later then [do not ask the user](https://developer.apple.com/forums/thread/721701). Nothing has to be set up on the developer website.

Without a profile, macOS clears the process's "entitlements validated" flag. That matters for the data protection keychain, which BloodBar does not use. If it ever does, embed a Developer ID profile with the App Groups capability first.

Each part takes the group from its own signature. A development build has none, so it does not touch the shared folder and its widget says that it needs a signed release.

`tools/widget.sh` does the rest:

| Command | Use |
| --- | --- |
| `build APP ARCH VERSION BUILD` | Builds both parts into APP for `arm64` or `x86_64` and macOS 14.4. The Command Line Tools are enough, except for the choices. Sign APP afterwards. |
| `sign APP IDENTITY TEAM` | Signs both parts and then APP with the hardened runtime and a timestamp, and runs `verify`. |
| `verify APP TEAM` | Fails unless all three have the team's Developer ID, exactly the expected entitlements, and the same version, processor and oldest macOS. |
| `choices APP` | Fails unless macOS can offer the choices of APP's widgets. |
| `test` | Tests the shared copy, also in another language and calendar. |
| `preview DIR` | Draws every state, light and dark, from `widget/sample.json`. Installs and reads nothing. |

### Where the release calls it

- `tools/package.sh`, after it writes the app's `Info.plist` and before `codesign`: `tools/widget.sh build "$app" "$arch" "$version" "$build"`
- `tools/ci/sign.sh`, in place of the `codesign --force --sign` line: `tools/widget.sh sign "$app" "$identity" "$APPLE_TEAM_ID"`. A later `codesign --force` on the app without `--entitlements` would remove the App Group; `verify` catches that.
- `tools/ci/check.sh`: `tools/widget.sh test`

## Check on a signed release

These need a Developer ID and a real desktop, so no test covers them:

1. Install the signed app, open it, and add every widget and size from the gallery. The figures match the menu, and macOS asks for no permission.
2. Refresh after some use. The widget follows.
3. Quit BloodBar for two hours. The figures turn pale, and the widget shows from when the oldest one is.
4. Update from the previous release. Saved sign-ins still work without a Keychain question.
5. Edit One Account, All Accounts, Burn-Down and History. Their lists have exactly the accounts, providers and quotas that are on, and History also has "Tokens per day" for Codex and Claude. Turn the chosen one off: the widget says so.
6. Add Amount. It says that amounts are off. Turn them on: the balance shows. Turn them off: it is gone.
7. Click both arrows of the Switcher.
8. Set a One Account to Claude and a Burn-Down to a quota of another provider, then use only Claude for a while. The log of `chronod` in Console shows no reload of `BloodBarBurnDown`. If it does, macOS does not tell the copy what the widgets are set to.
9. Do steps 1, 5, 6 and 7 on macOS 14.4 and on an Intel Mac.
