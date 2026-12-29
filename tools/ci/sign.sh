#!/bin/bash
# Run only on a fresh GitHub-hosted Mac in the main-only release environment.
set -euo pipefail
umask 077
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REF:-} == refs/heads/main && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ ${RELEASE_VERSION:?} == "$(node tools/version.mjs)" ]]
apps=(build/BloodBar.app build/intel/BloodBar.app)
arches=(arm64 x86_64)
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
# Hosted machines need the G2 intermediate and a matched identity in their search list.
curl -fsSL --retry 3 --max-time 60 --proto '=https' --proto-redir '=https' \
    https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer -o "$tmp/g2.cer"
printf '%s  %s\n' f16cd3c54c7f83cea4bf1a3e6a0819c8aaa8e4a1528fd144715f350643d2df3a "$tmp/g2.cer" | shasum -a 256 -c -
security list-keychains -d user -s "$chain" /Library/Keychains/System.keychain
security import "$tmp/g2.cer" -k "$chain" -t cert
# This file lives only in the runner's 0700 directory. Use macOS's own PKCS#12 encoder.
echo "Importing certificate and key as one identity"
# Some runner versions reject an empty PKCS#12 passphrase. Feed a random one to both tools via stdin.
printf '%s\n' "$password" | /usr/bin/openssl pkcs12 -export -in "$tmp/cert.pem" -inkey "$tmp/key.pem" -out "$tmp/identity.p12" -passout stdin
printf 'import "%s" -k "%s" -f pkcs12 -P %s -T /usr/bin/codesign\n' \
    "$tmp/identity.p12" "$chain" "$password" | security -i >/dev/null 2>&1
security find-identity -v -p codesigning "$chain" | grep -Fi "$identity" >/dev/null
rm "$tmp/key.pem" "$tmp/identity.p12"
printf 'set-key-partition-list -S apple-tool:,apple: -s -k %s "%s"\n' \
    "$password" "$chain" | security -i >/dev/null 2>&1
unset password
echo "Checking trust, team and signing identity"
security find-identity -v -p codesigning | grep -Fi "$identity" | grep -F 'Developer ID Application:' | grep -F "(${APPLE_TEAM_ID:?})" >/dev/null
# Submit both signed bundles together. Neither archive ships unless Apple accepts both.
mkdir "$tmp/submission"
for i in 0 1; do
    app=${apps[i]}
    arch=${arches[i]}
    lipo "$app/Contents/MacOS/BloodBar" -verify_arch "$arch"
    echo "Signing $app with a secure timestamp"
    tools/widget.sh sign "$app" "$identity" "$APPLE_TEAM_ID"
    codesign --verify --strict --deep "$app"
    ditto "$app" "$tmp/submission/$arch/BloodBar.app"
done
security delete-keychain "$chain"
echo "Submitting to Apple"
ditto -c -k --keepParent "$tmp/submission" "$tmp/submission.zip"

# The API key file is private; the identifiers are public metadata.
xcrun notarytool submit "$tmp/submission.zip" --key "$tmp/notary.p8" \
    --key-id "${APPLE_KEY_ID:?}" --issuer "${APPLE_ISSUER_ID:?}" \
    --wait --timeout 35m --output-format json > "$tmp/status.json"
jq '{id, status, message}' "$tmp/status.json"
jq -e '.status == "Accepted"' "$tmp/status.json" >/dev/null
for i in 0 1; do
    app=${apps[i]}
    arch=${arches[i]}
    xcrun stapler staple "$app"
    tools/verify-app.sh "$app" "$RELEASE_VERSION" "$arch"
    archive="BloodBar-$RELEASE_VERSION-macos-$arch.zip"
    ditto -c -k --keepParent "$app" "build/$archive"
    (cd build && shasum -a 256 "$archive" > "$archive.sha256")
done
