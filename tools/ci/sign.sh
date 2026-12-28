#!/bin/bash
# Run only on a fresh GitHub-hosted Mac in the main-only release environment.
set -euo pipefail
umask 077
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/main && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ ${RELEASE_VERSION:?} == "$(node tools/version.mjs)" ]]
app=build/BloodBar.app
tmp=$(mktemp -d "${RUNNER_TEMP:?}/sign.XXXXXXXX")
chain="$tmp/build.keychain-db"
cleanup() {
    security delete-keychain "$chain" >/dev/null 2>&1 || true
    rm -rf "$tmp"
}
trap cleanup EXIT

# Keep credential material out of process arguments, the checkout and logs.
printf '%s' "${APPLE_SIGNING_CERT_BASE64:?}" | base64 -D > "$tmp/cert.pem"
printf '%s' "${APPLE_SIGNING_KEY_BASE64:?}" | base64 -D > "$tmp/key.pem"
printf '%s' "${APPLE_NOTARY_KEY_BASE64:?}" | base64 -D > "$tmp/notary.p8"
unset APPLE_SIGNING_CERT_BASE64 APPLE_SIGNING_KEY_BASE64 APPLE_NOTARY_KEY_BASE64
openssl x509 -in "$tmp/cert.pem" -checkend 0 -noout
openssl x509 -in "$tmp/cert.pem" -pubkey -noout > "$tmp/public.pem"
openssl pkey -in "$tmp/key.pem" -pubout | cmp - "$tmp/public.pem"
identity=$(openssl x509 -in "$tmp/cert.pem" -noout -fingerprint -sha1 | cut -d= -f2 | tr -d :)
[[ $identity =~ ^[0-9A-Fa-f]{40}$ ]]

# security's interactive mode reads commands from stdin, not the process list.
password=$(openssl rand -hex 32)
printf 'create-keychain -p %s "%s"\nunlock-keychain -p %s "%s"\n' \
    "$password" "$chain" "$password" "$chain" | security -i >/dev/null 2>&1
security set-keychain-settings -lut 900 "$chain"
security import "$tmp/cert.pem" -k "$chain" -t cert
security import "$tmp/key.pem" -k "$chain" -t priv -f openssl -x -T /usr/bin/codesign
rm "$tmp/key.pem"
printf 'set-key-partition-list -S apple-tool:,apple: -s -k %s "%s"\n' \
    "$password" "$chain" | security -i >/dev/null 2>&1
unset password
security find-identity -v -p codesigning "$chain" | grep -F "$identity" | grep -F 'Developer ID Application:' | grep -F "(${APPLE_TEAM_ID:?})" >/dev/null
codesign --force --keychain "$chain" --sign "$identity" --timestamp --options runtime "$app"
codesign --verify --strict --deep "$app"
security delete-keychain "$chain"
ditto -c -k --keepParent "$app" "$tmp/submission.zip"

# The API key file is private; the identifiers are public metadata.
xcrun notarytool submit "$tmp/submission.zip" --key "$tmp/notary.p8" \
    --key-id "${APPLE_KEY_ID:?}" --issuer "${APPLE_ISSUER_ID:?}" \
    --wait --timeout 35m --output-format json > "$tmp/status.json"
jq '{id, status, message}' "$tmp/status.json"
jq -e '.status == "Accepted"' "$tmp/status.json" >/dev/null
xcrun stapler staple "$app"
tools/verify-app.sh "$app" "$RELEASE_VERSION"
archive="BloodBar-$RELEASE_VERSION-macos-arm64.zip"
ditto -c -k --keepParent "$app" "build/$archive"
(cd build && shasum -a 256 "$archive" > "$archive.sha256")
