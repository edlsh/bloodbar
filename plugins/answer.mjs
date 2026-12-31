// Turns what a plugin returned into BloodBar's snapshot. This checks the types; `finish` in snapshot.blood
// applies the same limits to the figures as for every other provider.
import {Refusal, checkedText} from "./manifest.mjs";

const wrong = (path, rule) => new Refusal(`${path} ${rule}`);
const absent = value => value === undefined || value === null;

function object(value, path) {
  if (absent(value)) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw wrong(path, "must be an object");
  return value;
}
function list(value, path, most) {
  if (absent(value)) return [];
  if (!Array.isArray(value)) throw wrong(path, "must be an array");
  if (value.length > most) throw wrong(path, `exceeds ${most} entries`);
  return value.map((item, i) => object(item, `${path}[${i}]`) ?? (() => { throw wrong(`${path}[${i}]`, "must be an object"); })());
}
function number(value, path) {
  if (absent(value)) return undefined;
  if (!Number.isFinite(value)) throw wrong(path, "must be a finite number");
  return value;
}
function neededNumber(value, path) {
  return number(value, path) ?? (() => { throw wrong(path, "is required and must be a finite number"); })();
}
function count(value, path) {
  const n = number(value, path);
  if (n !== undefined && !(Number.isSafeInteger(n) && n >= 0)) throw wrong(path, "must be a whole number from 0");
  return n;
}
const neededCount = (value, path) => count(neededNumber(value, path), path);
function text(value, path, cap = 256) {
  if (absent(value)) return undefined;
  if (typeof value !== "string") throw wrong(path, "must be a string");
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try { return checkedText(trimmed, cap); } catch { throw wrong(path, `is longer than ${cap} characters or has control characters`); }
}
function neededText(value, path, cap) {
  return text(value, path, cap) ?? (() => { throw wrong(path, "is required"); })();
}
function oneOf(value, path, names) {
  if (absent(value)) return undefined;
  if (!names.includes(value)) throw wrong(path, `must be ${names.join(", ")}`);
  return value;
}
function when(value, path) {
  if (absent(value)) return undefined;
  const at = new Date(value).getTime();
  if (!Number.isFinite(at)) throw wrong(path, "is not a valid date");
  return at;
}

function limit(value, path) {
  const w = object(value, path);
  return w ? {
    usedPercent: neededNumber(w.usedPercent, `${path}.usedPercent`),
    windowMinutes: number(w.windowMinutes, `${path}.windowMinutes`),
    resetsAt: when(w.resetsAt, `${path}.resetsAt`),
    resetDescription: text(w.resetDescription, `${path}.resetDescription`),
    quotaLimit: number(w.quotaLimit, `${path}.quotaLimit`),
    quotaUnit: text(w.quotaUnit, `${path}.quotaUnit`),
    nextRegenPercent: number(w.nextRegenPercent, `${path}.nextRegenPercent`),
    title: text(w.title, `${path}.title`),
  } : undefined;
}
function extra(e, i) {
  const path = `extraWindows[${i}]`;
  if (e.usageKnown !== undefined && typeof e.usageKnown !== "boolean") throw wrong(`${path}.usageKnown`, "must be true or false");
  return {
    id: neededText(e.id, `${path}.id`), title: neededText(e.title, `${path}.title`),
    window: limit(object(e.window, `${path}.window`) ?? e, `${path}.window`), usageKnown: e.usageKnown ?? true,
  };
}
function cost(value) {
  const c = object(value, "cost");
  return c ? {
    used: neededNumber(c.used, "cost.used"), limit: number(c.limit, "cost.limit") ?? 0,
    currency: text(c.currency, "cost.currency") ?? "USD", period: text(c.period, "cost.period"),
    resetsAt: when(c.resetsAt, "cost.resetsAt"), nextRegenAmount: number(c.nextRegenAmount, "cost.nextRegenAmount"),
    balance: number(c.balance, "cost.balance"),
  } : undefined;
}
function row(r, path) {
  return {
    label: neededText(r.label, `${path}.label`, 120), value: neededText(r.value, `${path}.value`, 120),
    secondaryValue: text(r.secondaryValue, `${path}.secondaryValue`, 120),
    progress: number(r.progress, `${path}.progress`), pace: number(r.pace, `${path}.pace`),
    severity: oneOf(r.severity, `${path}.severity`, ["normal", "warning", "critical"]),
    usageValue: number(r.usageValue, `${path}.usageValue`),
  };
}
function chart(value, path) {
  const c = object(value, path);
  return c ? {
    kind: oneOf(c.kind, `${path}.kind`, ["bars", "line"]) ?? (() => { throw wrong(`${path}.kind`, "is required"); })(),
    title: text(c.title, `${path}.title`, 120), unit: text(c.unit, `${path}.unit`, 120),
    points: list(c.points, `${path}.points`, 120).map((p, i) => ({
      label: neededText(p.label, `${path}.points[${i}].label`, 120), value: neededNumber(p.value, `${path}.points[${i}].value`),
    })),
  } : undefined;
}
function section(s, i) {
  const path = `details[${i}]`;
  return {
    title: text(s.title, `${path}.title`, 120),
    rows: list(s.rows, `${path}.rows`, 24).map((r, n) => row(r, `${path}.rows[${n}]`)),
    chart: chart(s.chart, `${path}.chart`),
  };
}

function day(value, path) {
  const name = neededText(value, path), at = Date.parse(`${name}T00:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(name) || !Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== name)
    throw wrong(path, "must be a valid YYYY-MM-DD date");
  return {name, at};
}
function currencyCode(value, path) {
  const code = neededText(value, path);
  if (!/^[A-Z]{3}$/.test(code)) throw wrong(path, "must be a three-letter uppercase currency");
  return code;
}
function history(value) {
  const h = object(value, "costUsage");
  if (!h) return undefined;
  const days = neededCount(h.historyDays, "costUsage.historyDays");
  if (days < 1 || days > 366) throw wrong("costUsage.historyDays", "must be from 1 through 366");
  const end = day(h.windowEnd, "costUsage.windowEnd"), start = end.at - (days - 1) * 86400000;
  if (!Array.isArray(h.entries)) throw wrong("costUsage.entries", "must be an array");
  const sums = new Map();
  list(h.entries, "costUsage.entries", 10000).forEach((e, i) => {
    const path = `costUsage.entries[${i}]`, on = day(e.date, `${path}.date`);
    if (on.at < start || on.at > end.at) throw wrong(`${path}.date`, "is outside of the declared days");
    const n = {
      inputTokens: neededCount(e.inputTokens, `${path}.inputTokens`), outputTokens: neededCount(e.outputTokens, `${path}.outputTokens`),
      reasoningTokens: count(e.reasoningTokens, `${path}.reasoningTokens`), requests: neededCount(e.requests, `${path}.requests`),
      // null says that nobody knows the price. A cost of 0 would look free.
      cost: e.cost === null ? 0 : neededNumber(e.cost, `${path}.cost`), estimatedCost: number(e.estimatedCost, `${path}.estimatedCost`),
    };
    const cached = (count(e.cacheReadTokens, `${path}.cacheReadTokens`) ?? 0) + (count(e.cacheWriteTokens, `${path}.cacheWriteTokens`) ?? 0);
    if (e.cost === null) n.unpricedRequestCount = Math.max(1, n.requests);
    if (cached > n.inputTokens) throw wrong(path, "has more cached tokens than inputTokens");
    if (n.cost < 0) throw wrong(`${path}.cost`, "must not be negative");
    if ((n.estimatedCost ?? 0) < 0 || (n.estimatedCost ?? 0) > n.cost) throw wrong(`${path}.estimatedCost`, "must be from 0 through cost");
    const model = text(e.model, `${path}.model`), key = `${on.name}\n${model ?? ""}`, sum = sums.get(key);
    if (!sum) { sums.set(key, {date: on.name, model, ...n}); return; }
    for (const [field, x] of Object.entries(n)) if (x !== undefined) sum[field] = (sum[field] ?? 0) + x;
    if (!Number.isFinite(sum.cost) || !Number.isSafeInteger(sum.inputTokens + sum.outputTokens)) throw wrong("costUsage", "adds up to too much");
  });
  return {
    currency: currencyCode(h.currency, "costUsage.currency"), historyDays: days,
    historyLabel: text(h.historyLabel, "costUsage.historyLabel") ?? (days === 1 ? "Today" : `Last ${days} days`), windowEnd: end.name,
    entries: [...sums.keys()].sort().map(key => sums.get(key)),
  };
}
function identity(value) {
  const i = object(value, "identity");
  return i ? Object.fromEntries(["email", "organization", "loginMethod", "accountID"].map(key => [key, text(i[key], `identity.${key}`)])) : undefined;
}

export function usage(returned) {
  let data = object(returned, "The answer");
  if (!data) throw wrong("The answer", "is empty");
  // CodexBar's plugins may return the figures alone or as `usage`; earlier BloodBar versions also took `snapshot`.
  data = object(data.usage, "usage") ?? object(data.snapshot, "snapshot") ?? data;
  if (data.empty !== undefined && typeof data.empty !== "boolean") throw wrong("empty", "must be true or false");
  return {
    primary: limit(data.primary, "primary"), secondary: limit(data.secondary, "secondary"), tertiary: limit(data.tertiary, "tertiary"),
    extraWindows: list(data.extraWindows, "extraWindows", 64).map(extra),
    cost: cost(data.cost), costUsage: history(data.costUsage), details: list(data.details, "details", 8).map(section),
    identity: identity(data.identity),
    subscriptionRenewsAt: when(data.subscriptionRenewsAt, "subscriptionRenewsAt"),
    subscriptionExpiresAt: when(data.subscriptionExpiresAt, "subscriptionExpiresAt"),
    dataConfidence: oneOf(data.dataConfidence, "dataConfidence", ["exact", "estimated", "percentOnly", "unknown"]),
    empty: data.empty ?? false,
  };
}
