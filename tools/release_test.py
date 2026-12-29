"""Run by tools/check-update.sh: which file of a release each Mac gets, and that the cask is valid Ruby without secrets."""
import pathlib
import plistlib
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import release


def files(*archs):
    return {"arch": "arm64", "tag": "v1.10.0", "draft": False, "preview": False, "assets": [
        {"name": f"BloodBar-1.10.0-macos-{a}.zip", "id": i + 1, "size": 9, "digest": "sha256:" + f"{i + 1:064x}"}
        for i, a in enumerate(archs)]}


class Release(unittest.TestCase):
    def test_each_mac_gets_its_own_file_and_never_an_older_or_foreign_one(self):
        with tempfile.TemporaryDirectory() as home:
            app = pathlib.Path(home, "BloodBar.app")
            both = files("arm64", "x86_64")
            self.assertEqual(release.pick("1.10.0", both, app).split()[1], "1")
            self.assertEqual(release.pick("1.10.0", both | {"arch": "x86_64"}, app).split()[1], "2")
            with self.assertRaises(SystemExit):
                release.pick("1.10.0", files("arm64") | {"arch": "x86_64"}, app)
            (app / "Contents").mkdir(parents=True)
            for bundle, version, fine in [("sh.edl.bloodbar", "1.9.0", True), ("sh.edl.bloodbar", "1.10.0", False), ("other", "1.9.0", False)]:
                (app / "Contents/Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier": bundle, "CFBundleShortVersionString": version}))
                if fine:
                    self.assertTrue(release.pick("1.10.0", both, app))
                else:
                    self.assertRaises(SystemExit, release.pick, "1.10.0", both, app)

    def test_cask_rejects_untrusted_code_before_installing_files(self):
        # Exercise the generated cask's callback without installing anything in Homebrew.
        stub = """
require 'pathname'
class AbstractFileDownloadStrategy; end
def cask(*args, &block); instance_eval(&block); end
%i[version arch on_arm on_intel depends_on sha256 url name desc homepage auto_updates app binary uninstall zap].each do |method|
  define_method(method) { |*| nil }
end
def appdir; Pathname('/Applications'); end
def staged_path; Pathname('/not/a/real/app'); end
def preflight(&block); @gate = block; end
def system_command(path, args: [])
  abort "missing signing identity" unless path == "/usr/bin/codesign" &&
    args.join(' ').include?("5Q4JNX7RE6") && args.join(' ').include?("sh.edl.bloodbar")
  exit 51
end
"""
        text = release.cask("1.10.0", files("arm64", "x86_64"))
        result = subprocess.run(["/usr/bin/ruby"], input=stub + text + "\ninstance_eval(&@gate) if @gate\n", text=True)
        self.assertEqual(result.returncode, 51)

    def test_a_bad_digest_never_gets_into_a_cask(self):
        bad = files("arm64", "x86_64")
        bad["assets"][1]["digest"] = 'sha256:"; system("x")'
        self.assertRaises(SystemExit, release.cask, "1.10.0", bad)

    def test_the_cask_names_the_processors_the_release_has(self):
        for archs, has, lacks in [(["arm64"], "depends_on arch: :arm64", "intel:"), (["arm64", "x86_64"], f'intel: "{2:064x}"', "depends_on arch")]:
            text = release.cask("1.10.0", files(*archs))
            self.assertIn(has, text)
            self.assertNotIn(lacks, text)
            subprocess.run(["/usr/bin/ruby", "-c"], input=text, text=True, check=True, stdout=subprocess.DEVNULL)


unittest.main()
