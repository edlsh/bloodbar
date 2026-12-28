// Native providers that use a Google sign-in, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (o) => `e30.${b64(o)}.c2ln`;
const at = (now, minutes) => new Date(now + minutes * 60000).toISOString().replace(/\.\d+Z/, "Z");
// Files are full paths in the port and paths under a temporary home in the checker.
const HOME = "/home";
const inHome = (t) => [
  ...(t.files ?? []).map((f) => ({ ...f, name: f.name.slice(HOME.length + 1) })),
  ...(t.tools ?? []).map((x) => ({ name: `bin/${x.program}`, value: `#!/bin/sh\ncat <<'END'\n${x.value}\nEND\n` })),
];
/** The same answers as plain text, so that the harness damages only the statuses. */
const whole = (replies) => replies.map(({ data, ...r }) => (data === undefined ? r : { ...r, body: JSON.stringify(data) }));
/** An address without its escapes: Swift and the port escape different, equally valid, characters. */
const plainUrl = (url) => { const u = new URL(url); return `${u.origin}${decodeURIComponent(u.pathname)}?${[...u.searchParams].map(([k, v]) => `${k}=${v.replace(/&/g, "%26")}`).join("&")}`; };
const VALUES = [undefined, null, "", " ", "abc", "12.5", 0, 1.5, true, {}];
/** Copies of an object with each value damaged once. The harness only damages answers, not files. */
export function* damagedFile(o, change = (v) => v, path = []) {
  const at = path.reduce((v, k) => v[k], o);
  for (const k of Object.keys(at)) {
    for (const to of VALUES) {
      const root = structuredClone(o);
      const place = path.reduce((v, k) => v[k], root);
      if (to === undefined) delete place[k]; else place[k] = to;
      yield [`file ${[...path, k].join(".")} = ${JSON.stringify(to) ?? "gone"} |`, change(root)];
    }
    if (at[k] && typeof at[k] === "object") yield* damagedFile(o, change, [...path, k]);
  }
}

export default {
  gemini: {
    settings: { HOME },
    oracle: (s, t) => ({ config: '{"id":"gemini"}', env: [], files: inHome(t) }),
    tidy: noAgent,
    // The app always supplies the home folder. An empty email is no email.
    accept: /no HOME$|file email = " ?" /,
    cases: (now) => {
      const file = (name, o) => ({ name: `${HOME}/.gemini/${name}`, value: typeof o === "string" ? o : JSON.stringify(o) });
      const login = (claims, more) => ({ access_token: "ya29.test", refresh_token: "1//r", id_token: jwt(claims), expiry_date: now + 3600000, ...more });
      const one = [file("oauth_creds.json", login({ email: "a@example.com" }))];
      const quota = { matches: ":retrieveUserQuota", data: { buckets: [
        { modelId: "gemini-3-pro-preview", remainingFraction: 0.75, resetTime: at(now, 700), tokenType: "REQUESTS" }, { modelId: "gemini-2.5-pro", remainingFraction: 0.6, resetTime: at(now, 1200) },
        { modelId: "gemini-2.5-pro", remainingFraction: 0.9, resetTime: at(now, 100) }, { modelId: "gemini-2.5-flash", remainingFraction: 1, resetTime: at(now, 90) }, { modelId: "gemini-2.5-flash-lite", remainingFraction: 0.123, resetTime: at(now, 50) }] } };
      const load = (data) => ({ matches: ":loadCodeAssist", data });
      const projects = { matches: "/v1/projects", data: { projects: [{ projectId: "other", labels: { a: "b" } }, { projectId: "lab", labels: { "generative-language": "enabled" } }, { projectId: "gen-lang-client-1" }] } };
      const fine = [load({ currentTier: { id: "standard-tier", name: "Standard" }, cloudaicompanionProject: "proj-1" }), quota];
      const ended = { ineligibleTiers: [{ reasonCode: "UNSUPPORTED_CLIENT", reasonMessage: "Please migrate", tierId: "free-tier" }] };
      return [
        { files: one, replies: fine },
        { name: "free", files: one, replies: [load({ currentTier: { id: "free-tier" } }), projects, quota] },
        { name: "workspace", files: [file("oauth_creds.json", login({ email: "b@corp.example", hd: "corp.example" })), file("settings.json", { security: { auth: { selectedType: "oauth-personal" } } })], replies: [load({ currentTier: { id: "free-tier" }, cloudaicompanionProject: { id: "proj-2" }, ...ended }), quota] },
        { name: "paid", files: one, replies: [load({ paidTier: { id: "g1-pro-tier", name: "Gemini Code Assist in Google One AI Pro" }, cloudaicompanionProject: { projectId: "proj-3" }, ...ended }), quota] },
        { name: "legacy", files: one, replies: whole([load({ currentTier: { id: "legacy-tier" }, cloudaicompanionProject: "p" }), quota]) },
        { name: "ended", files: one, replies: whole([load(ended), projects, quota]) },
        { name: "ended 403", files: one, replies: [load({ currentTier: { id: "free-tier" }, cloudaicompanionProject: "p", ...ended }), { matches: ":retrieveUserQuota", status: 403, data: { error: { code: 403, status: "SUBSCRIPTION_REQUIRED" } } }] },
        { name: "ended text", files: one, replies: [{ matches: ":loadCodeAssist", status: 403, body: "This client is no longer supported for Gemini Code Assist" }, quota] },
        { name: "no files", files: [], replies: fine },
        { name: "expired", files: [file("oauth_creds.json", login({}, { expiry_date: now - 1000 }))], replies: fine },
        { name: "key", files: [...one, file("settings.json", { security: { auth: { selectedType: "gemini-api-key" } } })], replies: fine },
        ...[...damagedFile(login({ email: "a@example.com" }), (o) => [file("oauth_creds.json", o)])].map(([name, files]) => ({ name, files, replies: whole(fine) })),
        ...[...damagedFile({ email: "a@example.com", hd: "x" }, (o) => [file("oauth_creds.json", login(o))])].map(([name, files]) => ({ name, files, replies: whole([load({ currentTier: { id: "free-tier" }, cloudaicompanionProject: "p" }), quota]) })),
      ];
    },
  },
  vertexai: {
    settings: { HOME },
    // gcloud renews its own sign-in in BloodBar and prints the token that CodexBar would fetch.
    oracle: (s, t) => ({
      config: '{"id":"vertexai"}', files: inHome(t),
      env: ["GOOGLE_APPLICATION_CREDENTIALS", "CLOUDSDK_CONFIG", "GOOGLE_CLOUD_PROJECT"].filter((n) => s[n]).map((name) => ({ name, value: s[name].replace(HOME, "$HOME") })),
      replies: [{ matches: "oauth2.googleapis.com/token", status: 200, body: JSON.stringify({ access_token: "ya29.new", expires_in: 3599 }), url: "", bytes: "", error: "", headers: [] }, ...t.replies],
    }),
    tidy: (s, now) => {
      noAgent(s, now);
      s.seen = s.seen.filter((r) => !r.url.startsWith("https://oauth2.googleapis.com/token"));
      for (const r of s.seen) r.url = plainUrl(r.url).replace(/(startTime|endTime)=[^&]*/g, "$1=TIME");
    },
    // A saved expiry without a token: CodexBar sends an empty token, the port asks gcloud for one.
    accept: /no HOME$|^file access_token = (gone|null|""|0|1\.5|true|\{\}) /,
    cases: (now) => {
      const adc = HOME + "/.config/gcloud/application_default_credentials.json";
      const user = { client_id: "id.apps.example", client_secret: "invented", refresh_token: "1//r", type: "authorized_user", id_token: jwt({ email: "a@example.com" }) };
      const service = { type: "service_account", client_email: "bot@proj-7.iam.gserviceaccount.example", private_key: "invented", project_id: "proj-7" };
      const file = (o, name = adc) => ({ name, value: JSON.stringify(o) });
      const config = (value, at = HOME + "/.config/gcloud") => ({ name: at + "/configurations/config_default", value });
      const project = config("[core]\naccount = a@example.com\nproject = proj-1\n");
      const tools = [{ name: "gcloud auth application-default print-access-token", program: "gcloud", value: "ya29.new\n" }];
      const series = (metric, value) => ({ metric: { type: "serviceruntime.googleapis.com/quota/" + metric, labels: { quota_metric: "aiplatform.googleapis.com/requests", limit_name: "PerMinute" } }, resource: { type: "consumer_quota", labels: { location: "us-central1" } }, points: [{ value: { int64Value: value } }] });
      const data = [{ matches: "allocation", data: { timeSeries: [series("allocation/usage", "12")] } }, { matches: "timeSeries", data: { timeSeries: [series("limit", "100")] } }];
      const plain = whole(data);
      return [
        { files: [file(user), project], tools, replies: data },
        { name: "fresh", files: [file({ ...user, access_token: "ya29.saved", token_expiry: at(now, 30) }), project], tools, replies: plain },
        { name: "stale", files: [file({ ...user, access_token: "ya29.saved", token_expiry: at(now, 3) }), project], tools, replies: plain },
        { name: "service", files: [file(service)], tools, replies: plain },
        { name: "service elsewhere", settings: { GOOGLE_APPLICATION_CREDENTIALS: HOME + "/keys/bot.json" }, files: [file({ ...service, project_id: " " }, HOME + "/keys/bot.json"), project], tools, replies: plain },
        { name: "own config", settings: { CLOUDSDK_CONFIG: HOME + "/gc" }, files: [file(user, HOME + "/gc/application_default_credentials.json"), config("project=corp.example:proj-2", HOME + "/gc")], tools, replies: plain },
        { name: "project from environment", settings: { GOOGLE_CLOUD_PROJECT: "proj-3" }, files: [file(user)], tools, replies: plain },
        { name: "no project", files: [file(user)], tools, replies: plain },
        { name: "empty project", settings: { GOOGLE_CLOUD_PROJECT: "proj-3" }, files: [file(user), config("project =")], tools, replies: plain },
        { name: "no files", files: [], tools, replies: plain },
        { name: "pages", files: [file(user), project], tools, replies: whole([{ matches: "pageToken", data: { nextPageToken: "p2&" } }, { matches: "allocation", data: { nextPageToken: "p2&" } }, data[1]]) },
        { name: "nothing used", files: [file(user), project], tools, replies: whole([{ matches: "timeSeries", data: {} }]) },
        ...[...damagedFile({ ...user, access_token: "ya29.saved", token_expiry: at(now, 30) }, (o) => [file(o), project])].map(([name, files]) => ({ name, files, tools, replies: plain })),
        ...[...damagedFile(service, (o) => [file(o), project])].map(([name, files]) => ({ name: "service " + name, files, tools, replies: plain })),
      ];
    },
  },
  googleaiultra: {
    // Isolation keeps CodexBar away from a real hermes: it then looks only inside a home that is not the process's own.
    settings: { HOME },
    oracle: (s, t) => ({
      config: '{"id":"googleaiultra"}', files: inHome(t),
      env: [{ name: "HOME", value: "$HOME/bin" }, { name: "PATH", value: "$HOME/bin:/usr/bin:/bin" }, { name: "CODEXBAR_TEST_SESSION_FILE_ISOLATION", value: "1" }],
    }),
    tidy: noAgent,
    cases: (now) => {
      const month = { label: "Monthly allowance", used_percent: 37.6, resets_at: at(now, 14000), detail: null };
      const report = { provider: "google-ai-ultra", source: "google", title: "Account limits", plan: null, fetched_at: at(now, -2), details: [], unavailable_reason: null, windows: [month] };
      const test = (name, value) => ({ name, tools: [{ name: "hermes usage --provider google-ai-ultra --json", program: "hermes", value: typeof value === "string" ? value : JSON.stringify(value) }], replies: [] });
      const reset = (resets_at) => test(`reset ${resets_at}`, { ...report, windows: [{ ...month, resets_at }] });
      return [
        test("report", report), test("no reset", { ...report, windows: [{ ...month, resets_at: null }] }), test("two", { ...report, windows: [month, month] }),
        test("others", { ...report, windows: [{ label: "Daily", used_percent: 5 }, month] }), test("none", { ...report, windows: [] }),
        ...["2027-03-31T12:34:56Z", "2028-03-30T00:00:00.5+02:00", "2027-01-31T23:59:59Z", "2027-01-01T00:00:00Z", "2027-05-31T00:00:00-07:00", at(now, -1)].map(reset),
        test("future", { ...report, fetched_at: at(now, 5) }), test("precise", { ...report, fetched_at: "2023-01-01T00:00:00.123456+00:00" }),
        test("signed out", { error: "Not signed in private-marker" }), test("reason", { unavailable_reason: "private-marker", windows: [] }), test("both", { error: "x", unavailable_reason: "please log in" }),
        test("empty error", { ...report, error: "" }), test("broken", "{broken"), test("empty", ""), test("list", "[]"), { name: "no hermes", tools: [], replies: [] },
        ...[...damagedFile(report)].map(([name, o]) => test(name, o)),
      ];
    },
  },
};
