"""Reads the manifest that `tools/update.sh check` saves. Used by deploy.sh and ci/tap.sh.

    release.py asset MANIFEST [APP]   version and SHA-256 for this Mac, one line; refuses what APP already has
    release.py cask MANIFEST          the Homebrew cask, for both processors
"""
import json
import pathlib
import plistlib
import re
import sys


def number(text):
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,3})(?:\.(?:0|[1-9][0-9]{0,3})){2}", text):
        raise SystemExit("Invalid release version.")
    return tuple(map(int, text.split(".")))


def release(path):
    with open(path) as f:
        data = json.load(f)
    found = data["release"]
    tag = found["tag_name"]
    if found["draft"] or found["prerelease"] or not tag.startswith("v"):
        raise SystemExit("Not a published stable release.")
    number(tag[1:])
    return tag[1:], data


def asset(version, data, arch):
    """Only the documented file is eligible. Do not trust file paths from the response."""
    found = [a for a in data["release"]["assets"] if a["name"] == f"BloodBar-{version}-macos-{arch}.zip"]
    if not found:
        return None
    one, = found
    if not 0 < one["size"] <= 67108864 or not re.fullmatch("sha256:[a-f0-9]{64}", one["digest"] or ""):
        raise SystemExit("Invalid release asset.")
    return one["digest"][7:]


def pick(version, data, app):
    if app.is_symlink():
        raise SystemExit("Refusing to replace an application symlink.")
    if app.exists():
        with (app / "Contents/Info.plist").open("rb") as f:
            installed = plistlib.load(f)
        if installed["CFBundleIdentifier"] != "sh.edl.bloodbar":
            raise SystemExit("An unrelated app is installed at this path.")
        if number(version) <= number(installed["CFBundleShortVersionString"]):
            raise SystemExit("No newer release to install.")
    one = asset(version, data, data["arch"])
    if one is None:
        raise SystemExit(f"BloodBar {version} has no file for {data['arch']}.")
    return f"{version} {one}"


CASK = """\
# Written by tools/ci/tap.sh in edlsh/bloodbar for each release. Changes here are overwritten.
cask "bloodbar" do
  arch arm: "arm64", intel: "x86_64"

  version "%(version)s"
  sha256 arm:   "%(arm)s",
         intel: "%(intel)s"

  url "https://github.com/edlsh/bloodbar/releases/download/v#{version}/BloodBar-#{version}-macos-#{arch}.zip"
  name "BloodBar"
  desc "AI quotas in the menu bar"
  homepage "https://github.com/edlsh/bloodbar"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: :sonoma

  app "BloodBar.app"
  binary "#{appdir}/BloodBar.app/Contents/MacOS/BloodBar", target: "bloodbar"

  uninstall quit:   "sh.edl.bloodbar",
            signal: ["TERM", "sh.edl.bloodbar"]

  zap trash: "~/.config/bloodbar"
end
"""


def cask(version, data):
    arm, intel = asset(version, data, "arm64"), asset(version, data, "x86_64")
    if arm is None or intel is None:
        raise SystemExit("The release does not have a file for every Mac.")
    return CASK % {"version": version, "arm": arm, "intel": intel}


if __name__ == "__main__":
    version, data = release(sys.argv[2])
    if sys.argv[1] == "cask":
        print(cask(version, data), end="")
    else:
        print(pick(version, data, pathlib.Path(sys.argv[3])))
