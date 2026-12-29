"""Run the restart worker under an old menu ancestor, never against the installed app."""
from pathlib import Path
import os
import subprocess
import tempfile

source = Path("tools/update.sh").read_text()
with tempfile.TemporaryDirectory(prefix="bb-restart-") as t:
    root = Path(t)
    # Use a private executable and simulate LaunchServices with a stub. Refuse
    # to run if the worker still targets the Applications directory.
    app = root / "BloodBar.app"
    program = app / "Contents/MacOS/BloodBar"
    program.parent.mkdir(parents=True)
    worker = root / "worker"
    copy = source.replace("/Applications/BloodBar.app", str(app))
    assert "/Applications/" not in copy and str(app) in copy
    fake = root / "fake.c"
    fake.write_text("""
#include <unistd.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <sys/wait.h>
int main(int argc, char **argv) {
    if (argc == 3 && !strcmp(argv[1], "finish")) {
        if (!fork()) {
            execl("/bin/bash", "/bin/bash", getenv("TEST_WORKER"), "restart", argv[2], (char *)0);
            return 43;
        }
        int status;
        wait(&status);
        FILE *out = fopen(getenv("TEST_STATUS"), "w");
        fprintf(out, "%d", WEXITSTATUS(status)); fclose(out);
        return 0;
    }
    if (getenv("OLD")) {
        unsetenv("OLD");
        char parent[32]; snprintf(parent, sizeof(parent), "%d", getpid());
        if (!fork()) {
            execl(argv[0], argv[0], "finish", parent, (char *)0);
            return 44;
        }
        wait(NULL); return 42;
    }
    FILE *file = fopen(getenv("TEST_STARTED"), "w");
    fprintf(file, "%d", getpid()); fclose(file);
    sleep(8);
}
""")
    subprocess.run(["cc", str(fake), "-o", str(program)], check=True)
    worker.write_text("open() { \"$app/Contents/MacOS/BloodBar\" >/dev/null 2>&1 & }\n" + copy)
    for args in [[], ["menu"]]:
        marker = root / f"new-{len(args)}"
        status = root / f"exit-{len(args)}"
        env = dict(OLD="yes", TEST_WORKER=str(worker), TEST_STARTED=str(marker),
                   TEST_STATUS=str(status), PATH="/usr/bin:/bin")
        # Reap the old menu before waiting for its descendant to finish.
        # Otherwise the old process is a zombie until the restart script exits.
        with subprocess.Popen([str(program), *args], env=env) as old:
            assert old.wait(timeout=14) == -15, "restart missed its menu ancestor"
        import time
        for _ in range(95):
            if status.exists() and status.read_text():
                break
            time.sleep(.1)
        assert marker.exists() and status.read_text() == "0", "replacement did not launch"
        os.kill(int(marker.read_text()), 15)
print("Menu ancestor exits before relaunch.")
