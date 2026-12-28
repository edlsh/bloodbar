// Kiro, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const CHAT = "kiro-cli chat --no-interactive";
const tool = (name, value) => ({ name, program: name.split(" ")[0].split("/").at(-1), value });
const who = tool("kiro-cli whoami", "Logged in with Google\nEmail: a@example.com");
const usage = (value) => tool(CHAT + " /usage --v2", value);
const context = tool(CHAT + " /context --v2", "Context window: 12.5% used\n\u001b[1mContext files\u001b[0m 3% \nTools 4.25%\nKiro responses 5%\nYour prompts 0.25%");
const db = (rows) => tool("sqlite3 -readonly -json", JSON.stringify(Object.entries(rows).map(([key, value]) => ({ key, value }))));
const token = JSON.stringify({ access_token: "tok-1", refresh_token: "r" });
const arn = (region) => JSON.stringify({ arn: "arn:aws:codewhisperer:" + region + ":123456789012:profile/ABC" });
const login = db({ "kirocli:odic:token": token, "api.codewhisperer.profile": arn("us-east-1") });
const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
// CodexBar finds the CLI through a login shell, and reads a real database. The stand-in CLI makes both.
const stand = (t) => {
  const print = (s) => "cat <<'END'\n" + s + "\nEND\n";
  const sql = ["CREATE TABLE auth_kv (key TEXT, value TEXT);", "CREATE TABLE state (key TEXT, value TEXT);"];
  const saved = t.tools.find((x) => x.program === "sqlite3");
  for (const { key, value } of saved ? JSON.parse(saved.value) : []) sql.push("INSERT INTO " + (key.startsWith("api.") ? "state" : "auth_kv") + " VALUES (" + quote(key) + ", " + quote(value) + ");");
  const folder = '"$HOME/Library/Application Support/kiro-cli"';
  const make = "rm -rf " + folder + "\n" + (saved ? "mkdir -p " + folder + "\n/usr/bin/sqlite3 " + folder + "/data.sqlite3 <<'SQL'\n" + sql.join("\n") + "\nSQL\n" : "");
  const arms = t.tools.filter((x) => x.program === "kiro-cli").map((x) => '"' + x.name.slice(9) + '")\n' + (x === who || x.name.endsWith("whoami") ? make : "") + print(x.value) + (x.value.startsWith("error:") ? "exit 2\n" : "") + ";;\n");
  return "#!/bin/sh\ncase \"$*\" in\n" + arms.join("") + "esac\n";
};
export default {
  kiro: {
    // accept: a currency that is not a three-letter code. CodexBar shows the cost with it; BloodBar leaves the cost out and keeps the rest.
    // Also one fixed expiry time: late in a full run the two clocks are minutes apart, so its countdown can show the next hour. It matches when run alone.
    accept: / reply 0 usageBreakdownList\.0\.(currency = "|bonuses\.0\.expiresAt = 1798700000$)/,
    settings: { HOME: "/home" },
    oracle: (s, t) => ({
      config: '{"id":"kiro"}', env: [],
      files: [{ name: ".zshenv", value: 'export PATH="$HOME/bin:$PATH"\n' }, ...(t.tools?.length ? [{ name: "bin/kiro-cli", value: stand(t) }] : [])],
    }),
    tidy: (s) => {
      noAgent(s);
      // CodexBar makes its first check before the stand-in CLI has written this case's database, so it can still see the last region.
      // The check carries no sign-in; the request that does is compared in full.
      for (const r of s.seen ?? []) if (r.method === "HEAD") r.url = r.url.replace(/^https:\/\/(codewhisperer\.us-east-1|q\.eu-central-1)\.amazonaws\.com\/$/, "kiro");
      // Both sides use their own clock, a few minutes apart by the end of a run.
      for (const d of s.out?.snapshot?.details ?? []) for (const r of d.rows) r.secondaryValue = r.secondaryValue?.replace(/(Expires in (?:\d+d )?(?:\d+h )?)\d+m/, "$1some m").replace(/≈ ([\d.]+) c/, (_, x) => "≈ " + Number(x).toPrecision(2) + " c");
    },
    cases: (now) => {
      const sec = Math.floor(now / 1000);
      const credit = (more) => ({ resourceType: "CREDIT", currentUsageWithPrecision: 13603.49, usageLimitWithPrecision: 10000, currentOveragesWithPrecision: 3603.49, overageCapWithPrecision: 10000, overageCharges: 144.1397, overageRate: 0.04, currency: "USD", nextDateReset: sec + 900000, bonuses: [], ...more });
      const api = (more, top) => [{ matches: "amazonaws.com", data: { nextDateReset: sec + 800000, overageConfiguration: { overageStatus: "ENABLED" }, usageBreakdownList: [credit(more), { resourceType: "OTHER", currentUsageWithPrecision: 1, usageLimitWithPrecision: 2 }], ...top } }];
      // Only the last case has every field damaged: each case starts the stand-in CLI several times.
      const fixed = (more, top) => api(more, top).map(({ data, ...r }) => ({ ...r, body: JSON.stringify(data) }));
      const down = [{ matches: "amazonaws.com", status: 403 }];
      const bar = "█".repeat(30);
      const days = "Estimated Usage | resets on 2027-06-01 | KIRO PRO\n\n🎁 Bonus credits: 45.53/2000 credits used,\n    expires in 19 days\n\n\u001b[1mCredits\u001b[0m (1000.00 of 1000 covered in plan)\n" + bar + " 100%\n\nOverages: \u001b[1mEnabled\u001b[0m  billed at $0.04 per request\nCredits used: 40.29\nEst. cost: $1.61 USD\n\nTo manage your plan navigate to https://app.kiro.dev/account/usage";
      const pro = days.replace(/,\n +expires in 19 days/, "");
      const grants = [{ displayName: " Old ", currentUsage: 5, usageLimit: 10, expiresAt: sec - 90000 }, { displayName: "", bonusCode: "WELCOME", currentUsageWithPrecision: 100.5, usageLimitWithPrecision: 500, expiresAt: sec + 770000 }, { description: "Friends", currentUsage: 1, usageLimit: 40, expiresAt: sec + 19800 }, { currentUsage: 1, usageLimit: 0 }, { currentUsage: 0, usageLimit: 5 }];
      const free = (name, text) => ({ name, tools: [who, usage(text), context], replies: down });
      return [
        // First, while the two clocks still agree: these count days from now.
        { name: "no database", tools: [who, usage(days), context], replies: fixed() },
        free("bonus next line", "| KIRO PRO |\n" + bar + " 80%\n(40.00 of 50 covered in plan), resets on 02/01\nBonus credits:\n5.00/10 credits used, expires in 7 days\n1,000.5/2,000 credits used, expires in 3 days\n3/4"),
        free("bonus named", "Estimated Usage | resets on 2027-01-01 | KIRO PRO\nBonus credits\n┃ Kiro re:Invent bonus credits: 0.00/10000 credits used, expires in 59 days ┃\nCredits (25.25 of 1000 covered in plan), 2.5%"),
        free("bonus zero", "| KIRO FREE |\n(30.00 of 50 covered in plan)\nBonus credits: 0/0 credits used, expires in 1 day"),
        { name: "far region", tools: [who, db({ "kirocli:odic:token": token, "api.codewhisperer.profile": arn("ap-south-1") }), usage(pro), context], replies: fixed() },
        { name: "odd profile", tools: [who, db({ "kirocli:odic:token": token, "api.codewhisperer.profile": "{}" }), usage(pro)], replies: fixed() },
        { name: "empty token", tools: [who, db({ "kirocli:odic:token": "{}", "kirocli:social:token": token }), usage(pro)], replies: fixed() },
        { name: "plain name", tools: [tool("kiro-cli whoami", "You are logged in with IAM Identity Center\nb@example.com"), usage(pro)], replies: down },
        { name: "old CLI", tools: [who, tool(CHAT + " /usage --v2", "error: unexpected argument '--v2' found"), tool(CHAT + " /usage", pro), tool(CHAT + " /context --v2", "error: unknown option --v2"), tool(CHAT + " /context", context.value)], replies: down },
        free("bonus short", "| KIRO FREE |\n(30.00 of 50 covered in plan)\nBonus credits: 2.00/5"),
        { tools: [who, login, usage(pro), context], replies: fixed() },
        { name: "bonus no report", tools: [who, login, usage("Nothing here")], replies: fixed({ bonuses: grants }) },
        { name: "euro", tools: [who, db({ "kirocli:odic:token": token, "kirocli:social:token": "{}", "api.codewhisperer.profile": arn("eu-central-1") })], replies: fixed({ currency: "EUR" }) },
        { name: "no overage", tools: [who, login, usage(pro)], replies: fixed({ currentOveragesWithPrecision: undefined, currentUsageWithPrecision: 12.345, bonuses: undefined }, { overageConfiguration: undefined }) },
        { name: "signed out", tools: [tool("kiro-cli whoami", "You are not logged in"), login, usage("Please run kiro-cli login")], replies: fixed() },
        { name: "signed out but works", tools: [tool("kiro-cli whoami", "Login required"), login, usage(pro), context], replies: fixed({ bonuses: grants }) },
        { name: "signed out, odd report", tools: [tool("kiro-cli whoami", "Login required"), login, usage("Nothing")], replies: fixed() },
        free("free", "| KIRO FREE        |\n" + bar + " 25%\n(12.50 of 50 covered in plan), resets on 01/15"),
        free("this year", "| KIRO PRO+ |\n(12.50 of 50 covered in plan), resets on 12/31"),
        free("last year", "| KIRO PRO |\n" + bar + " 7%\nresets on 02/30"),
        free("not a bonus", "| KIRO FREE |\n(30.00 of 50 covered in plan)\nFiles: 2/5 credits used\nBonus credits\nText\n2/5 credits used"),
        free("managed", "\u001b[38;5;141mPlan: Q Developer Pro\u001b[0m\nYour plan is managed by admin\nOverages: Disabled"),
        free("summary", "Plan: KIRO  power MAX | 3 usage breakdowns\nOverages:   "),
        free("no usage", "Plan: Q Developer Pro\nTip: run /context"),
        free("empty plan", "Plan:   \nYour plan is managed by admin"),
        free("could not", "Could not retrieve usage information"),
        free("nothing", ""),
        { name: "offline", tools: [who, login, usage(pro), context], replies: [{ matches: "HEAD https", error: "The Internet connection appears to be offline." }, ...fixed()] },
        { name: "service offline", tools: [who, login, usage(pro), context], replies: [{ matches: "POST https", error: "The network connection was lost." }, ...fixed()] },
        { name: "disabled", tools: [who, db({ "kirocli:social:token": token }), usage(pro)], replies: fixed({ currency: undefined, nextDateReset: undefined }, { overageConfiguration: { overageStatus: "disabled" } }) },
        { name: "all bonuses", tools: [who, login, usage(pro)], replies: fixed({ bonuses: grants }) },
        { name: "bonus", tools: [who, login, usage(pro)], replies: api({ bonuses: grants.slice(1, 2) }) },
      ];
    },
  },
};
