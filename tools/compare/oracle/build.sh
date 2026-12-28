#!/bin/sh
# Adds the checker to a scratch copy of CodexBar 0.88.2 and builds it. Usage: build.sh <CodexBar copy>
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
cd "$1"
mkdir -p Sources/Oracle
cp "$here/Oracle.swift" Sources/Oracle/
grep -q '"Oracle"' Package.swift || python3 - <<'E'
s = open("Package.swift").read()
i = s.index(".executableTarget(")
open("Package.swift", "w").write(s[:i] + '.executableTarget(name: "Oracle", dependencies: ["CodexBarCore"], path: "Sources/Oracle"),\n            ' + s[i:])
E
swift build --product Oracle
