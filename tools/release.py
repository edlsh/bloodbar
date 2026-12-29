"""Reads the manifest that `tools/update.sh check` saves. Used by deploy.sh and homebrew.sh.

    release.py asset MANIFEST [APP]   version, asset ID and SHA-256 for this Mac, one line; refuses what APP already has
    release.py cask MANIFEST          the Homebrew cask for every processor the release has a file for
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
    tag = data["tag"]
    if data["draft"] or data["preview"] or not tag.startswith("v"):
        raise SystemExit("Not a published stable release.")
    number(tag[1:])
    return tag[1:], data


def asset(version, data, arch):
    """Only the documented file is eligible. Do not trust file paths from the response."""
    found = [a for a in data["assets"] if a["name"] == f"BloodBar-{version}-macos-{arch}.zip"]
    if not found:
        return None
    one, = found
    if not 0 < one["size"] <= 67108864 or not re.fullmatch("sha256:[a-f0-9]{64}", one["digest"] or ""):
        raise SystemExit("Invalid release asset.")
    return int(one["id"]), one["digest"][7:]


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
    return f"{version} {one[0]} {one[1]}"


CASK = """\
# Written by tools/homebrew.sh from the release's own digests. Do not edit.

# The repository is private. GitHub CLI signs in by itself, so no token is in an address, an argument or this file.
class BloodBarRelease < AbstractFileDownloadStrategy
  def fetch(timeout: nil)
    raise "BloodBar needs macOS %(minimum)s." if MacOS.full_version < "%(minimum)s"
    return if cached_location.exist?

    gh = [HOMEBREW_PREFIX, Pathname("/opt/homebrew"), Pathname("/usr/local")].map { |x| x/"bin/gh" }.find(&:executable?)
    raise "Install GitHub CLI and sign in: brew install gh && gh auth login" unless gh

    temporary_path.dirname.mkpath
    command! gh, args:    ["release", "download", "v#{version}", "--repo", "github.com/edlsh/bloodbar",
                           "--pattern", File.basename(url), "--output", temporary_path, "--clobber"],
                 env:     { "GH_PROMPT_DISABLED" => "1", "GH_NO_UPDATE_NOTIFIER" => "1" },
                 timeout: timeout
    temporary_path.rename(cached_location)
    create_symlink_to_cached_download(cached_location)
  end
end

cask "bloodbar" do
%(head)s

  url "https://github.com/edlsh/bloodbar/releases/download/v#{version}/BloodBar-#{version}-macos-%(name)s.zip",
      using: BloodBarRelease
  name "BloodBar"
  desc "AI quotas in the menu bar"
  homepage "https://github.com/edlsh/bloodbar"

  auto_updates true
  depends_on formula: "gh"
%(needs)s

  preflight do
    candidate = staged_path/"BloodBar.app"
    raise "Invalid app" if candidate.symlink?
    requirement = 'anchor apple generic and identifier "sh.edl.bloodbar" and certificate leaf[subject.OU] = "5Q4JNX7RE6" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
    system_command "/usr/bin/codesign", args: ["--verify", "--deep", "--strict", "-R=#{requirement}", candidate.to_s]
    system_command "/usr/bin/xcrun", args: ["stapler", "validate", candidate.to_s]
    system_command "/usr/sbin/spctl", args: ["--assess", "--type", "execute", candidate.to_s]
    system_command "/usr/bin/lipo", args: [(candidate/"Contents/MacOS/BloodBar").to_s, "-verify_arch", "%(name)s"]
    info = system_command "/usr/libexec/PlistBuddy", args: ["-c", "Print :CFBundleShortVersionString", (candidate/"Contents/Info.plist").to_s]
    raise "Release version mismatch" unless info.stdout.strip == version.to_s
  end

  app "BloodBar.app"
  binary "#{appdir}/BloodBar.app/Contents/MacOS/BloodBar", target: "bloodbar"

  uninstall quit:   "sh.edl.bloodbar",
            signal: ["TERM", "sh.edl.bloodbar"]

  zap trash: "~/.config/bloodbar"
end
"""


def cask(version, data):
    arm, intel = asset(version, data, "arm64"), asset(version, data, "x86_64")
    if arm is None:
        raise SystemExit("Invalid release asset.")
    if intel is None:
        # Releases before the Intel build need macOS 15 on Apple silicon.
        head = f'  version "{version}"\n  sha256 "{arm[1]}"'
        name, minimum, needs = "arm64", "15.0", "  depends_on arch: :arm64\n  depends_on macos: \">= :sequoia\""
    else:
        head = (f'  arch arm: "arm64", intel: "x86_64"\n\n  version "{version}"\n'
                f'  sha256 arm:   "{arm[1]}",\n         intel: "{intel[1]}"')
        name, minimum, needs = "#{arch}", "14.4", "  depends_on macos: \">= :sonoma\""
    return CASK % {"head": head, "name": name, "needs": needs, "minimum": minimum}


if __name__ == "__main__":
    version, data = release(sys.argv[2])
    if sys.argv[1] == "cask":
        print(cask(version, data), end="")
    else:
        print(pick(version, data, pathlib.Path(sys.argv[3])))
