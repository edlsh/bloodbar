#!/bin/bash
# The desktop widget: build it into an app, sign it, check it. See docs/WIDGET.md.
set -euo pipefail
usage() {
    cat >&2 <<'TEXT'
usage: tools/widget.sh build APP ARCH VERSION BUILD   put the widget into APP, signed for this Mac only; then sign APP
       tools/widget.sh sign APP IDENTITY TEAM         sign the widget and APP with a Developer ID
       tools/widget.sh verify APP TEAM                check a signed APP and its widget
       tools/widget.sh choices APP                    fail unless macOS can offer the choices of APP's widgets
       tools/widget.sh test                           test the shared copy
       tools/widget.sh preview DIR                    draw the widget from invented figures
TEXT
    exit 2
}
here=$(cd "$(dirname "$0")" && pwd)
source=$here/../widget
id=sh.edl.bloodbar
min=14.4
appex=Contents/PlugIns/BloodBarWidget.appex
sync=Contents/PlugIns/BloodBarWidgetSync.bundle
fail() { echo "widget: $1" >&2; exit 1; }

compile() { # OUT ARCH, then more arguments
    local out=$1 arch=$2
    shift 2
    xcrun swiftc -swift-version 5 -O -whole-module-optimization -gnone \
        -target "$arch-apple-macos$min" -o "$out" "$@"
}
plist() { # FILE ID NAME TYPE VERSION BUILD, then a further key
    cat > "$1" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$2</string>
<key>CFBundleName</key><string>$3</string>
<key>CFBundleDisplayName</key><string>BloodBar</string>
<key>CFBundleExecutable</key><string>$3</string>
<key>CFBundlePackageType</key><string>$4</string>
<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
<key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
<key>CFBundleShortVersionString</key><string>$5</string>
<key>CFBundleVersion</key><string>$6</string>
<key>LSMinimumSystemVersion</key><string>$min</string>
${7:-}</dict></plist>
PLIST
    plutil -lint "$1" >/dev/null
}
entitlements() { # FILE GROUP, then a further key
    cat > "$1" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>${3:-}<key>com.apple.security.application-groups</key><array><string>$2</string></array></dict></plist>
PLIST
    plutil -lint "$1" >/dev/null
}
# What macOS must know about the choices in a widget before it starts one. Only Xcode has the program that writes this.
INTENTS='["AppIntent","EntityQuery","AppEntity","TransientEntity","AppEnum","AppShortcutProviding","AppShortcutsProvider","AnyResolverProviding","AppIntentsPackage","DynamicOptionsProvider"]'
choices() { # APPEX ARCH, after compile wrote $temp/choices.swiftconstvalues
    local out=$1/Contents/Resources tool sdk
    if ! tool=$(xcrun --find appintentsmetadataprocessor 2>/dev/null); then
        echo "widget: without Xcode, the widgets of this build offer no choice of accounts" >&2
        return 0
    fi
    sdk=$(xcrun --sdk macosx --show-sdk-path)
    mkdir -p "$out"
    printf '%s\n' "$source"/{Data,Figures,Choices,View,Charts,Days,Amount,Widget}.swift > "$temp/sources"
    echo "$temp/choices.swiftconstvalues" > "$temp/values"
    "$tool" --toolchain-dir "$(dirname "$(dirname "$(dirname "$tool")")")" --module-name BloodBarWidget --sdk-root "$sdk" \
        --xcode-version "$(xcodebuild -version | awk '/^Build version/ {print $3}')" --platform-family macOS --deployment-target "$min" \
        --target-triple "$2-apple-macos$min" --bundle-identifier "$id.widget" --source-file-list "$temp/sources" --swift-const-vals-list "$temp/values" \
        --binary-file "$1/Contents/MacOS/BloodBarWidget" --compile-time-extraction --deployment-aware-processing --force --output "$out"
    offers "$1"
}
offers() { # APPEX: fails unless macOS can find every choice
    local missing
    missing=$(python3 -I - "$1/Contents/Resources/Metadata.appintents/extract.actionsdata" 2>/dev/null <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
want = {"actions": ["ChooseAccount", "ChooseProvider", "ChooseQuota", "ChooseHistory", "ChooseAmount", "TurnPage"], "entities": ["AccountChoice", "ProviderChoice", "QuotaChoice", "HistoryChoice"], "queries": ["AccountChoices", "ProviderChoices", "QuotaChoices", "HistoryChoices"], "enums": ["AmountKind"]}
print(" ".join(name for kind, names in want.items() for name in names if name not in (data[kind] if isinstance(data[kind], dict) else [x["identifier"] for x in data[kind]])))
PY
    ) || fail "the widget has no data about its choices, so nobody could choose an account or provider in it. Build it with Xcode."
    [[ -z $missing ]] || fail "the widget's data about its choices lacks $missing, so nobody could use them. See choices() in tools/widget.sh."
}
SANDBOX='<key>com.apple.security.app-sandbox</key><true/>'
value() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist"; }
# The widget must be the app's own: same version, same processor, same oldest macOS.
matches() {
    local app=$1 part file arch
    arch=$(lipo -archs "$app/Contents/MacOS/BloodBar")
    for part in "$appex" "$sync"; do
        [[ -d "$app/$part" && ! -L "$app/$part" ]] || fail "$part is missing"
        file="$app/$part/Contents/MacOS/$(value "$app/$part" CFBundleExecutable)"
        [[ $(lipo -archs "$file") == "$arch" ]] || fail "$part is not for $arch"
        vtool -show-build "$file" | grep -E "minos ${min/./\\.}(\\.0)?$" >/dev/null || fail "$part does not support macOS $min"
        for key in CFBundleShortVersionString CFBundleVersion; do
            [[ $(value "$app/$part" "$key") == "$(value "$app" "$key")" ]] || fail "$part has another $key than the app"
        done
    done
}
entitled() { # PATH: the entitlements of a signature, as sorted JSON
    codesign -d --entitlements - --xml "$1" 2>/dev/null | plutil -convert json -o - - | python3 -I -c 'import json, sys; print(json.dumps(json.load(sys.stdin), sort_keys=True))'
}
verify() {
    local app=$1 team=$2 part name want group
    [[ $team =~ ^[A-Z0-9]{10}$ ]] || fail "not a team ID: $team"
    group="$team.$id"
    matches "$app"
    offers "$app/$appex"
    # Exactly these: a further entitlement, such as one for debuggers, is a mistake.
    want="{\"com.apple.security.application-groups\": [\"$group\"]}"
    [[ $(entitled "$app") == "$want" ]] || fail "the app has other entitlements than its App Group"
    want="{\"com.apple.security.app-sandbox\": true, \"com.apple.security.application-groups\": [\"$group\"]}"
    [[ $(entitled "$app/$appex") == "$want" ]] || fail "the widget has other entitlements than the sandbox and its App Group"
    [[ -z $(codesign -d --entitlements - --xml "$app/$sync" 2>/dev/null) ]] || fail "$sync has entitlements"
    for part in "" "$appex" "$sync"; do
        case "$part" in "") name=$id ;; "$appex") name=$id.widget ;; *) name=$id.widget-sync ;; esac
        codesign --verify --strict -R="anchor apple generic and identifier \"$name\" and certificate leaf[subject.OU] = \"$team\" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists" "$app/$part" ||
            fail "$name does not have the Developer ID signature of $team"
        codesign -dv "$app/$part" 2>&1 | grep -E 'flags=0x[0-9a-f]+\([a-z,-]*runtime' >/dev/null || fail "$name has no hardened runtime"
    done
}

[[ $# -gt 0 ]] || usage
command=$1
shift
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
case "$command:$#" in
build:4)
    app=$1 arch=$2 version=$3 build=$4
    [[ -d "$app/Contents" ]] || fail "no app at $app"
    case "$arch" in arm64 | x86_64) ;; *) fail "unsupported architecture: $arch" ;; esac
    [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $build =~ ^[0-9]+$ ]] || fail "not a version and build number: $version $build"
    rm -rf "${app:?}/$appex" "${app:?}/$sync"
    mkdir -p "$app/$appex/Contents/MacOS" "$app/$sync/Contents/MacOS"
    echo "$INTENTS" > "$temp/intents.json"
    # An extension starts in Foundation, which then finds the code marked @main.
    compile "$app/$appex/Contents/MacOS/BloodBarWidget" "$arch" -parse-as-library -application-extension -module-name BloodBarWidget \
        -Xlinker -e -Xlinker _NSExtensionMain -Xlinker -dead_strip -emit-const-values-path "$temp/choices.swiftconstvalues" \
        -Xfrontend -const-gather-protocols-file -Xfrontend "$temp/intents.json" "$source"/{Data,Figures,Choices,View,Charts,Days,Amount,Widget}.swift
    choices "$app/$appex" "$arch"
    compile "$app/$sync/Contents/MacOS/BloodBarWidgetSync" "$arch" -parse-as-library -emit-library -module-name BloodBarWidgetSync \
        -Xlinker -bundle -Xlinker -dead_strip "$source"/{Data,Figures,Choices,View,Charts,Days,Amount,Placed,Sync}.swift
    strip -x "$app/$appex/Contents/MacOS/BloodBarWidget" "$app/$sync/Contents/MacOS/BloodBarWidgetSync" 2>/dev/null
    plist "$app/$appex/Contents/Info.plist" "$id.widget" BloodBarWidget 'XPC!' "$version" "$build" \
        '<key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string></dict>'
    plist "$app/$sync/Contents/Info.plist" "$id.widget-sync" BloodBarWidgetSync BNDL "$version" "$build"
    # Without an App Group neither part touches shared data, so a development build says that it has no widget.
    printf '<plist version="1.0"><dict>%s</dict></plist>' "$SANDBOX" > "$temp/widget.plist"
    codesign --force --sign - "$app/$sync"
    codesign --force --sign - --entitlements "$temp/widget.plist" "$app/$appex"
    matches "$app"
    ;;
sign:3)
    app=$1 identity=$2 team=$3
    [[ $team =~ ^[A-Z0-9]{10}$ ]] || fail "not a team ID: $team"
    matches "$app"
    offers "$app/$appex"
    # macOS lets an App Group that starts with the signing team in without a provisioning profile.
    entitlements "$temp/app.plist" "$team.$id"
    entitlements "$temp/widget.plist" "$team.$id" "$SANDBOX"
    set -- --force --sign "$identity" --timestamp --options runtime
    codesign "$@" "$app/$sync"
    codesign "$@" --entitlements "$temp/widget.plist" "$app/$appex"
    codesign "$@" --entitlements "$temp/app.plist" "$app"
    verify "$app" "$team"
    ;;
verify:2) verify "$@" ;;
choices:1) offers "$1/$appex" ;;
test:0)
    compile "$temp/tests" "$(uname -m)" -parse-as-library "$source"/{Data,Figures,Choices,View,Charts,Days,Amount,Placed,Tests}.swift
    "$temp/tests" "$source/sample.json" "$source/figures.json"
    # Again in another language and calendar, because dates and amounts must not depend on English.
    if ! other=$("$temp/tests" "$source/sample.json" "$source/figures.json" -AppleLanguages "(fa)" -AppleLocale "fa_IR@calendar=persian"); then
        grep '^FAIL' <<< "$other" || true
        fail "these tests fail in Persian with the Persian calendar"
    fi
    ;;
preview:1)
    mkdir -p "$1"
    compile "$temp/preview" "$(uname -m)" -parse-as-library "$source"/{Data,Figures,Choices,View,Charts,Days,Amount,Preview}.swift
    "$temp/preview" "$source/sample.json" "$1" "$source/figures.json"
    ;;
*) usage ;;
esac
