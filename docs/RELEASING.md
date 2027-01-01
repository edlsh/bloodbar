# Release BloodBar

1. Update the stable `MAJOR.MINOR.PATCH` constant in [src/host/http.blood](../src/host/http.blood).
   Use a patch for fixes, minor for features, major for incompatible changes.
2. Open a PR. Two Ubuntu jobs check and package the Linux CLI and desktop. The macOS job checks generated files, tests, lint, memory, CLI sign-ins and native controls.
   Review **all** build and workflow code before merging. The release runs trusted code from main.
3. Merge after checks pass. GitHub rebuilds that commit, signs with Developer ID and hardened runtime,
   submits to Apple, staples the accepted ticket and checks the extracted ZIP with Gatekeeper.
   Only then does it create the annotated `vMAJOR.MINOR.PATCH` tag and publish the ZIP and its SHA-256
   on [Releases](https://github.com/edlsh/bloodbar/releases). The deployment is recorded in the
   [release environment](https://github.com/edlsh/bloodbar/deployments).
   A PR or ordinary main commit doesn't publish anything.

The CLI, Info.plist, tag, ZIPs and Linux archives all use the same version. Both Mac architectures are built separately, including [the widget](WIDGET.md). Both go in one notarization submission and each extracted ZIP must pass verification. The Linux archives and their checksums come from this run’s two Linux jobs; the signing job does not execute Linux code. The build number is the commit count with full history.
An ad-hoc build from `tools/package.sh` is for local development only. Never publish one.

## Deployment to a Mac

Use `tools/deploy.sh` from a trusted checkout, or the signed app's **Check for Updates…** command.
Both use the matching GitHub release asset and its digest, not a fresh build of the current branch.
A machine needs command line tools (for stapler) and write access to Applications, but no GitHub account.
The first switch from ad-hoc to Developer ID signing may require fresh Keychain authorization.
GitHub never gets remote control of a user's Mac.

## Homebrew

After a release is published, the job **Update the Homebrew tap** writes `Casks/bloodbar.rb` in
[edlsh/homebrew-tap](https://github.com/edlsh/homebrew-tap) with [tools/ci/tap.sh](../tools/ci/tap.sh). That push starts the
tap's own test, which installs BloodBar on clean Apple silicon and Intel Macs. If the job fails, the release itself is fine:
rerun only that job. It never goes back to an older version.

## Provisioning and rotation

Use an environment named **release** with a deployment branch rule allowing **only the main branch**, no tags.
Do not put credentials in repository-wide variables. Restrict write access to trusted maintainers.
Set the environment variable `APPLE_TEAM_ID` to the public Developer ID team. The installer
pins that team and the bundle ID in [tools/verify-app.sh](../tools/verify-app.sh).

Configure these **environment secrets** from your configured secrets manager. Base64 is encoding, not encryption.

| Name | Value |
| --- | --- |
| APPLE_SIGNING_CERT_BASE64 | Developer ID Application certificate in PEM, then base64 |
| APPLE_SIGNING_KEY_BASE64 | Matching traditional RSA PEM key, then base64 |
| APPLE_NOTARY_KEY_BASE64 | App Store Connect team API key (.p8), then base64 |
| APPLE_KEY_ID, APPLE_ISSUER_ID | That key’s ID and team issuer ID |
| TAP_DEPLOY_KEY | Private half of an SSH deploy key with write access to the tap only |

Use a dedicated key with the Developer role. The runner imports the certificate into a temporary keychain and
removes it after signing. No credential goes into the release. Test rotations with a new patch version.
The signing certificate must be renewed before expiry. Do not revoke an old certificate as part of routine renewal.

## Recovery

- No tag or upload on a build, signing, notarization or archive validation failure. Check the failed step and
  the Apple submission ID if one exists. Never bypass a failed verification.
- After resolving a transient issue, rerun the failed job. If main moved without a release, use
  **Actions → BloodBar → Run workflow** on main with the exact current version.
- If a draft was left after a partial upload, inspect it before taking any action. Never overwrite a published
  release or retarget a tag. For a code correction or rollback, ship a new, higher patch version.
- To run the checks yourself on an Apple silicon Mac with Blood 0.0.30, Node 22+ and Xcode tools with Apple Clang 17+,
  use `tools/ci/check.sh`. It does not request signing credentials.
