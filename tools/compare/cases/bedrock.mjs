// AWS Bedrock, checked against CodexBar's Swift code. The keys are the invented examples of AWS's own documentation style.
import { createHash, createHmac } from "node:crypto";
import { noAgent } from "../native.mjs";
const HOME = "/home";
const ID = "AKIDEXAMPLE";
const SECRET = "invented+secret/key";
const EXPORT = "aws configure export-credentials --profile work --format process";
const REGION = "aws configure get region --profile work";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const mac = (key, s) => createHmac("sha256", key).update(s).digest();
/** AWS Signature Version 4 worked out a third time, with Node's crypto, from the request that was really sent. */
function signature(r) {
  const h = Object.fromEntries(r.headers.map((l) => [l.slice(0, l.indexOf(":")).toLowerCase(), l.slice(l.indexOf(":") + 1).trim()]));
  h.host ??= new URL(r.url).host;
  const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/([^/]+)\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(h.authorization ?? "");
  if (!m) return "unreadable signature";
  const [, id, day, region, service, names, given] = m;
  if (hash(r.body) !== h["x-amz-content-sha256"] || !h["x-amz-date"].startsWith(day)) return "wrong hash or day";
  const canonical = ["POST", "/", "", ...names.split(";").map((n) => `${n}:${h[n]}`), "", names, h["x-amz-content-sha256"]].join("\n");
  const text = ["AWS4-HMAC-SHA256", h["x-amz-date"], `${day}/${region}/${service}/aws4_request`, hash(canonical)].join("\n");
  const key = [day, region, service, "aws4_request"].reduce(mac, `AWS4${SECRET}`);
  return `${mac(key, text).toString("hex") === given ? "valid" : "INVALID"} ${id} ${region} ${service} ${names}`;
}

export default {
  bedrock: {
    settings: { HOME, AWS_ACCESS_KEY_ID: ID, AWS_SECRET_ACCESS_KEY: SECRET, CODEXBAR_BEDROCK_BUDGET: "200" },
    // A real aws may be installed: AWS_CLI_PATH always names a stand-in, which fails unless the case has an answer for it.
    oracle: (s, t) => {
      const says = (name) => (t.tools ?? []).find((x) => x.name === name);
      const part = (test, name) => (says(name) ? `case "$*" in *${test}*) cat <<'END'\n${says(name).value}\nEND\nexit 0;; esac\n` : "");
      return {
        config: '{"id":"bedrock"}', files: [{ name: "bin/aws", value: `#!/bin/sh\n${part("export-credentials", EXPORT)}${part("region", REGION)}exit 1\n` }],
        env: [...Object.entries(s).filter(([k, v]) => k !== "HOME" && v).map(([name, value]) => ({ name, value })), { name: "AWS_CLI_PATH", value: "$HOME/bin/aws" }],
      };
    },
    tidy: (s, now) => {
      // Asking whose keys these are is BloodBar's own, for the answer that it keeps.
      s.seen = (s.seen ?? []).filter((r) => !r.url.includes("://sts."));
      for (const r of s.seen) {
        const said = signature(r);
        r.headers = [...r.headers.filter((h) => !/^(authorization|x-amz-date|x-amz-content-sha256|host):/i.test(h)), `signature: ${said}`];
        r.url = new URL(r.url).href;
        r.body = r.body.replace(/"(Start|End)Time":[\d.]+/g, '"$1Time":0');
      }
      noAgent(s, now);
    },
    cases: () => {
      const group = (name, Amount) => ({ Keys: [name], Metrics: { UnblendedCost: { Amount, Unit: "USD" } } });
      const month = (...Groups) => ({ TimePeriod: { Start: "2026-12-01", End: "2026-12-29" }, Total: {}, Groups, Estimated: true });
      const cost = (data, more) => ({ matches: "://ce.", data, ...more });
      const spend = { ResultsByTime: [month(group("Amazon Bedrock", "42.505"), group("Claude Sonnet 5 (Amazon Bedrock Edition)", "100.25"), group("Amazon S3", "9.99"), group("amazon bedrock credits", "-2.5"))] };
      const metric = (Id, ...Values) => ({ Id, Label: Id, StatusCode: "Complete", Timestamps: Values.map(() => 1798416000), Values });
      const watch = (data, more) => ({ matches: "://monitoring.", data, ...more });
      const activity = { MetricDataResults: [metric("inputTokens", 1200000, 34567.5), metric("outputTokens", 250000), metric("requests", 812, 400)], Messages: [] };
      const tools = (o, area) => [{ name: EXPORT, program: "aws", value: typeof o === "string" ? o : JSON.stringify(o) }, ...(area ? [{ name: REGION, program: "aws", value: area + "\n" }] : [])];
      const profile = { AWS_ACCESS_KEY_ID: "", AWS_SECRET_ACCESS_KEY: "", AWS_PROFILE: "work" };
      const session = { Version: 1, AccessKeyId: "ASIAEXAMPLE", SecretAccessKey: SECRET, SessionToken: "session/token==", Expiration: "2026-12-30T00:00:00Z" };
      const whole = (list) => list.map(({ data, ...r }) => ({ ...r, body: JSON.stringify(data) }));
      const fine = [cost(spend), watch(activity)];
      const plain = whole(fine);
      const area = (AWS_REGION) => ({ name: `area ${AWS_REGION}`, settings: { AWS_REGION }, replies: plain });
      return [
        { replies: fine },
        { name: "no budget", settings: { CODEXBAR_BEDROCK_BUDGET: "" }, replies: plain },
        ...["abc", "0", "-5", "1e3", " 50 ", "12.345", "100"].map((b) => ({ name: `budget ${b}`, settings: { CODEXBAR_BEDROCK_BUDGET: b }, replies: plain })),
        { name: "session token", settings: { AWS_SESSION_TOKEN: "session/token==", AWS_REGION: "eu-west-1" }, replies: plain },
        ...["us-west-2", "cn-north-1", "us-gov-west-1", "eusc-de-east-1", "us-iso-east-1", "us-isob-east-1", "eu-isoe-west-1", "us-isof-south-1", "not a region", "x.example.com/"].map(area),
        { name: "profile", settings: profile, tools: tools(session, "ap-southeast-2"), replies: plain },
        { name: "profile without region", settings: profile, tools: tools({ ...session, SessionToken: undefined }), replies: plain },
        { name: "profile own region", settings: { ...profile, AWS_REGION: "eu-central-1" }, tools: tools(session, "ap-southeast-2"), replies: plain },
        { name: "profile signed out", settings: profile, tools: [], replies: plain },
        { name: "profile unreadable", settings: profile, tools: tools("not json", "us-west-2"), replies: plain },
        { name: "profile no key", settings: profile, tools: tools({ ...session, AccessKeyId: " " }), replies: plain },
        { name: "profile and keys", settings: { AWS_PROFILE: "work" }, tools: tools(session, "us-west-2"), replies: plain },
        { name: "profile chosen", settings: { AWS_PROFILE: "work", CODEXBAR_BEDROCK_AUTH_MODE: "Profile" }, tools: tools(session, "us-west-2"), replies: plain },
        { name: "keys chosen", settings: { ...profile, CODEXBAR_BEDROCK_AUTH_MODE: "keys" }, tools: tools(session), replies: plain },
        { name: "profile chosen without name", settings: { CODEXBAR_BEDROCK_AUTH_MODE: "profile" }, replies: plain },
        { name: "cost pages", replies: whole([{ matches: "://ce.", data: { ...spend, NextPageToken: "same" } }, watch(activity)]) },
        { name: "metric pages", replies: whole([cost(spend), watch({ ...activity, NextToken: "same" })]) },
        { name: "metric messages", replies: whole([cost(spend), watch({ ...activity, Messages: [{ Code: "MaxMetricsExceeded", Value: "x" }] })]) },
        { name: "metric partial", replies: whole([cost(spend), watch({ MetricDataResults: [{ ...metric("inputTokens", 5), StatusCode: "PartialData" }] })]) },
        { name: "no activity", replies: whole([cost(spend), watch({ MetricDataResults: [] })]) },
        ...[999, 999.5, 1000, 999949, 999950, 1250000].map((n) => ({ name: `count ${n}`, replies: whole([cost(spend), watch({ MetricDataResults: [metric("inputTokens", n), metric("requests", n)] })]) })),
        { name: "nothing spent", replies: whole([cost({ ResultsByTime: [month()] }), watch(activity)]) },
        ...["DataUnavailableException", "com.amazonaws.ce#DataUnavailableException", "ValidationException"].map((c) => ({ name: `error ${c}`, replies: [cost({ __type: c, message: "x" }, { status: 400 }), watch(activity)] })),
        { name: "error nested", replies: whole([cost({ Error: { Code: "DataUnavailableException" } }, { status: 400 }), watch(activity)]) },
        { name: "not allowed", replies: whole([cost({ __type: "AccessDeniedException" }, { status: 400 }), watch(activity)]) },
        { name: "token ended", replies: whole([cost({ __type: "ExpiredTokenException" }, { status: 400 }), watch(activity)]) },
      ];
    },
  },
};
