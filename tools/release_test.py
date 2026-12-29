"""Run by tools/check-update.sh: which file of a release each Mac gets, and that the cask is valid Ruby."""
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
    return {"arch": "arm64", "release": {"tag_name": "v1.10.0", "draft": False, "prerelease": False, "assets": [
        {"name": f"BloodBar-1.10.0-macos-{a}.zip", "size": 9, "digest": "sha256:" + f"{i + 1:064x}"}
        for i, a in enumerate(archs)]}}


class Release(unittest.TestCase):
    def test_each_mac_gets_its_own_file_and_never_an_older_or_foreign_one(self):
        with tempfile.TemporaryDirectory() as home:
            app = pathlib.Path(home, "BloodBar.app")
            both = files("arm64", "x86_64")
            self.assertEqual(release.pick("1.10.0", both, app), f"1.10.0 {1:064x}")
            self.assertEqual(release.pick("1.10.0", both | {"arch": "x86_64"}, app), f"1.10.0 {2:064x}")
            with self.assertRaises(SystemExit):
                release.pick("1.10.0", files("arm64") | {"arch": "x86_64"}, app)
            (app / "Contents").mkdir(parents=True)
            for bundle, version, fine in [("sh.edl.bloodbar", "1.9.0", True), ("sh.edl.bloodbar", "1.10.0", False), ("other", "1.9.0", False)]:
                (app / "Contents/Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier": bundle, "CFBundleShortVersionString": version}))
                if fine:
                    self.assertTrue(release.pick("1.10.0", both, app))
                else:
                    self.assertRaises(SystemExit, release.pick, "1.10.0", both, app)

    def test_a_bad_digest_never_gets_into_a_cask(self):
        bad = files("arm64", "x86_64")
        bad["release"]["assets"][1]["digest"] = 'sha256:"; system("x")'
        self.assertRaises(SystemExit, release.cask, "1.10.0", bad)

    def test_the_cask_gives_each_mac_its_file_and_refuses_a_release_without_one(self):
        text = release.cask("1.10.0", files("arm64", "x86_64"))
        self.assertIn(f'arm:   "{1:064x}"', text)
        self.assertIn(f'intel: "{2:064x}"', text)
        subprocess.run(["/usr/bin/ruby", "-c"], input=text, text=True, check=True, stdout=subprocess.DEVNULL)
        for only in ["arm64", "x86_64"]:
            self.assertRaises(SystemExit, release.cask, "1.10.0", files(only))


unittest.main()
