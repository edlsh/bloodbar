// JetBrains AI: settings files and logs of the IDEs, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const HOME = "/home";
const SUPPORT = HOME + "/Library/Application Support/";
// The exact command lines, as tried by hand on an invented folder.
const FIND = "/usr/bin/find -L " + SUPPORT + "JetBrains " + SUPPORT + "Google -maxdepth 3 -depth 1 -print -o -depth 2 ! -name options -prune -o -depth 3 -name AIAssistantQuotaManager2.xml -exec /usr/bin/stat -L -f %Fm %N {} +";
const LOGS = HOME + "/Library/Logs/";
const two = (n, w = 2) => String(n).padStart(w, "0");
/** The start of a log line: local time. */
const stamp = (t) => { const d = new Date(t); return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) + "," + two(d.getMilliseconds(), 3); };
const QUOTA = " [   8326]   INFO - #c.i.m.l.c.q.QuotaManager2Impl - New quota state is: ";
const REFILL = " [2707002]   INFO - #c.i.m.l.c.q.QuotaManager2Impl - New quota refill state is: ";
const JUNIE = " [  67837]   INFO - #c.i.m.l.a.m.AiaActivationTransmitter - Received message from junie: quota_update:";
const OFF = "Error(exception=com.intellij.ml.llm.core.AIAssistantForbiddenException: Usage of AI Assistant is prohibited by machine-wide settings (AirMigration))";
const escape = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/\n/g, "&#10;");
const xml = (quota, refill) => '<application>\n  <component name="AIAssistantQuotaManager2">\n' + (refill === undefined ? "" : '    <option name="nextRefill" value="' + escape(typeof refill === "string" ? refill : JSON.stringify(refill)) + '" />\n')
  + (quota === undefined ? "" : '    <option name="quotaInfo" value="' + escape(typeof quota === "string" ? quota : JSON.stringify(quota, null, 1)) + '" />\n') + "  </component>\n</application>";

export default {
  jetbrains: {
    settings: { HOME },
    // The checker's files are as old as the run; BloodBar gets the same age from find and stat.
    oracle: (s, t) => ({
      config: JSON.stringify({ id: "jetbrains" }), env: [], files: t.files.map((f) => ({ ...f, name: f.name.slice(HOME.length + 1) })),
    }),
    tidy: noAgent,
    // Swift reads "0x10", "inf" and "nan" as numbers; no IDE writes them. A blank plan name is no plan name.
    // "own path": that setting lives in CodexBar's app, out of the checker's reach. With it, CodexBar names no IDE, and so does the port.
    accept: /no HOME$|^own path as recorded$|= "(0x10|inf|nan)" |quota type = " ?5?" /,
    cases: (now) => {
      const saved = (dir, value) => ({ name: SUPPORT + dir + "/options/AIAssistantQuotaManager2.xml", value });
      const log = (dir, ...lines) => ({ name: LOGS + dir + "/idea.log", value: lines.join("\n") + "\n" });
      // What find prints for these files.
      const found = (files) => {
        const out = new Set();
        for (const f of files) {
          if (f.name.startsWith(SUPPORT)) { out.add(f.name.split("/").slice(0, 6).join("/")); if (f.name.endsWith("Manager2.xml")) out.add((now / 1000).toFixed(9) + " " + f.name); }
        }
        return [...out].join("\n") + "\n";
      };
      const test = (name, files, more) => ({ name, files, tools: [{ name: FIND, program: "find", value: found(files) }, { name: "/usr/bin/stat -L -f %Fm " + SUPPORT, program: "stat", value: (now / 1000).toFixed(9) + "\n" }, ...files.filter((f) => f.name.startsWith(LOGS)).map((f) => ({ name: "/usr/bin/tail -c 4194304 " + f.name, program: "tail", value: f.value }))], replies: [], ...more });
      const old = now - 86400000;
      const soon = now + 3600000;
      const until = "2028-09-22T21:00:00Z";
      const next = new Date(now + 9 * 86400000).toISOString();
      const quota = { type: "Available", current: "346495.294", maximum: "6489986.397", until, tariffQuota: { current: "346495.294", maximum: "1000000", available: "653504.706" }, topUpQuota: { current: "0", maximum: "5489986.397", available: "4489986.397" } };
      const refill = { type: "Known", next, amount: "1000000", duration: "30d" };
      const q1 = (t, used = 500000) => stamp(t) + QUOTA + "Available(current=" + used + ", maximum=6489986.397, until=" + until + ", tariffQuota=QuotaDetails(current=" + used + ", maximum=1000000, available=1), topUpQuota=QuotaDetails(current=0, maximum=5489986.397, available=5489986.397))";
      const q2 = (t) => stamp(t) + QUOTA + "Available(quota=JbaiQuota(license=TESTLICENSE, current=16966.18, maximum=6489986.397, quotaID=JbaiQuotaId(quotaId=TESTLICENSE, userId=null), until=" + until + ", tariffQuota=Details(current=16966.18, maximum=1000000, available=983033.82), topUpQuota=Details(current=0, maximum=5489986.397, available=5489986.397)))";
      const bare = (t) => stamp(t) + QUOTA + "Available(current=1, maximum=9, until=" + until + ", tariffQuota=QuotaDetails(current=2.5E5, maximum=1.0E6, available=1))";
      const r1 = (t) => stamp(t) + REFILL + "Known(next=" + next + ", tariff=QuotaRefillInfoTariff(amount=1000000, duration=30d))";
      const r2 = (t) => stamp(t) + REFILL + "Known(refill=JbaiQuotaRefill(tariff=JbaiQuotaTariff(amount=1000000, period=30d), next=" + next + ", last=2026-10-11T17:00:32.124Z))";
      const money = (amount) => ({ amount });
      const junie = { license: "TESTLICENSE", current: money("16966.18"), maximum: money("6489986.397"), until: 1853269200000, tariffQuota: { current: money("16966.18"), maximum: money("1000000.0"), available: money("983033.82") }, topUpQuota: { current: money("0.0"), maximum: money("5489986.397"), available: money("5489986.397") } };
      const j = (t, o = junie) => stamp(t) + JUNIE + JSON.stringify(o);
      const ij = "JetBrains/IntelliJIdea2026.2";
      const both = (name, ...lines) => [test(name + " with file", [saved(ij, xml(quota, refill)), log(ij, ...lines)]), test(name + " log only", [{ name: SUPPORT + ij + "/x", value: "" }, log(ij, ...lines)])];
      const damage = (o, make, path = []) => Object.keys(path.reduce((v, k) => v[k], o)).flatMap((k) => {
        const inner = path.reduce((v, p) => v[p], o)[k];
        return [undefined, null, "", "abc", " 5", "5", "-5", "1e3", "0x10", "inf", "nan", 7, 0, -1, true, {}, "2026-01-01T00:00:00Z"].map((to) => {
          const root = structuredClone(o);
          const place = path.reduce((v, p) => v[p], root);
          if (to === undefined) delete place[k]; else place[k] = to;
          return make([...path, k].join(".") + " = " + (JSON.stringify(to) ?? "gone"), root);
        }).concat(inner && typeof inner === "object" ? damage(o, make, [...path, k]) : []);
      });
      return [
        test("file", [saved(ij, xml(quota, refill))]),
        test("file without topup", [saved("JetBrains/PyCharm2026.1", xml({ type: "Available", current: "25", maximum: "100", until }, refill))]),
        test("file without refill", [saved("Google/AndroidStudio2026.1.1", xml(quota))]),
        test("bad refill", [saved(ij, xml(quota, "x"))]),
        test("past refill", [saved(ij, xml(quota, { ...refill, next: "2026-01-01T00:00:00Z" }))]),
        test("no quota", [saved(ij, xml(undefined, refill))]), test("empty quota", [saved(ij, xml("", refill))]), test("bad quota", [saved(ij, xml("{", refill))]),
        test("not xml", [saved(ij, "{}")]), test("empty file", [saved(ij, "")]),
        test("nothing", []), test("unknown program", [saved("JetBrains/Toolbox1", xml(quota, refill))]), test("no version", [saved("JetBrains/Fleet", xml(quota, refill))]),
        test("own path", [saved(ij, xml(quota, refill))], { settings: { JETBRAINS_IDE_BASE_PATH: SUPPORT + ij } }),
        test("versions", [{ name: SUPPORT + "JetBrains/GoLand2026.10/x", value: "" }, { name: SUPPORT + "JetBrains/GoLand2026.9/x", value: "" }, log("JetBrains/GoLand2026.10", q1(old)), log("JetBrains/GoLand2026.9", q1(old + 1, 9))]),
        test("same time", [{ name: SUPPORT + "JetBrains/GoLand2026.10/x", value: "" }, { name: SUPPORT + "JetBrains/GoLand2026.9/x", value: "" }, log("JetBrains/GoLand2026.10", q1(old)), log("JetBrains/GoLand2026.9", q1(old, 9))]),
        ...both("old log", r1(old), q1(old)), ...both("new log", r1(soon), q1(soon)), ...both("license log", q2(soon), r2(soon)), ...both("junie", r2(old), j(soon)), ...both("plain", bare(soon)),
        ...both("moved to Air", r1(old), j(soon), stamp(soon) + REFILL + OFF, stamp(soon) + QUOTA + OFF), ...both("unknown state", q1(old), stamp(soon) + QUOTA + "Unknown"), ...both("two quotas", q1(old), q1(soon, 7)),
        ...both("unknown refill", r1(old), stamp(soon) + REFILL + "Unknown", q1(soon)), ...both("other lines", "java.lang.Error", q1(soon), "\tat x.y(Z.java)", ""), ...both("windows line ends", q1(soon) + "\r"),
        ...both("bad time", "2026-13-45" + q1(soon).slice(10)), ...both("infinite", q1(soon, "9e999")), ...both("zero", q1(soon).replace("maximum=1000000", "maximum=0")), ...both("bad until", q1(soon).replace(until, "x")),
        test("unfinished", [{ name: SUPPORT + ij + "/x", value: "" }, { name: LOGS + ij + "/idea.log", value: q1(old) + "\n" + q1(soon, 5) }]),
        ...damage(quota, (n, o) => test("quota " + n, [saved(ij, xml(o, refill))])), ...damage(refill, (n, o) => test("refill " + n, [saved(ij, xml(quota, o))])),
        ...damage(junie, (n, o) => test("junie " + n, [{ name: SUPPORT + ij + "/x", value: "" }, log(ij, r1(old), j(soon, o))])),
      ];
    },
  },
};
