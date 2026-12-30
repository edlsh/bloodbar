// Runs entirely inside QuickJS. Only text and numbers cross to the host, which keeps the returned functions.
// A plugin sees only defineProvider and the ctx of its fetchUsage. The host checks everything again.
(calc) => {
  let provider, answer, input, stored = new Map(), changed = false, last = 0;
  const waiting = [], open = new Map(), failures = new WeakMap(), logged = [], cached = new Map();

  function defineProvider(p) {
    if (provider || typeof p.fetchUsage !== "function") throw new Error("Expected a provider");
    provider = p;
  }

  // Failures that the host may name. Every other error of a plugin stays generic.
  const kinds = {
    authenticationExpired: "authentication-expired", missingCredential: "missing-credential", permissionDenied: "permission-denied",
    rateLimited: "rate-limited", providerUnavailable: "provider-unavailable", parseFailure: "parse-failure",
    networkFailure: "network-failure", apiFailure: "api-failure",
  };
  const temporary = ["rate-limited", "provider-unavailable", "network-failure", "api-failure"];
  function classified(kind, message, retryAfter, details) {
    const error = Object.assign(new Error(message), details);
    failures.set(error, {kind, message, retryAfter});
    return error;
  }
  const fail = Object.freeze(Object.fromEntries(Object.entries(kinds).map(([name, kind]) => [name, (message, options) => {
    let retryAfter;
    if (options !== undefined) {
      if (!temporary.includes(kind)) throw new TypeError("retry options are supported only for transient failures");
      retryAfter = Number(options?.retryAfterSeconds);
      if (!Number.isFinite(retryAfter) || retryAfter < 0) throw new RangeError("retryAfterSeconds must be a non-negative finite number");
    }
    return classified(kind, message === undefined ? "" : String(message), retryAfter);
  }])));

  const send = (method, url, options, json) => new Promise((resolve, reject) => {
    waiting.push({call: {method, url: String(url), options}, json, resolve, reject});
  });
  function posted(options) {
    if (!options || typeof options !== "object") throw new TypeError("POST requires options");
    if ("form" in options) {
      const {form} = options;
      if ("body" in options || !form || typeof form !== "object" || Array.isArray(form) || Object.values(form).some(v => typeof v !== "string"))
        throw new TypeError("POST form requires a string-to-string map and no JSON body");
    } else if (JSON.stringify(options.body) === undefined) throw new TypeError("POST requires a JSON body");
    return options;
  }
  const promised = make => { try { return make(); } catch (error) { return Promise.reject(error); } };
  const http = Object.freeze({
    get: (url, options = {}) => send("GET", url, options),
    getJSON: (url, options = {}) => send("GET", url, options, true),
    post: (url, options) => promised(() => send("POST", url, posted(options))),
    postJSON: (url, options) => promised(() => send("POST", url, posted(options), true)),
    getWithOptional: (url, optional, options = {}) => promised(() => send("GET", url, {
      ...options,
      optional: typeof optional === "string" ? {method: "GET", url: optional, options}
        : {method: "POST", url: String(optional.url), options: posted(optional)},
    })),
    checkStatus(status, {only200, authError, message = `HTTP ${status}`, rateLimitMessage = message} = {}) {
      if (only200 ? status === 200 : status >= 200 && status < 300) return;
      if (status === 401) throw authError ?? fail.authenticationExpired(message);
      if (status === 403) throw authError ?? fail.permissionDenied(message);
      if (status === 429) throw fail.rateLimited(rateLimitMessage);
      throw status >= 500 && status < 600 ? fail.providerUnavailable(message) : fail.apiFailure(message);
    },
  });

  function valid(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new TypeError("invalid date");
    return date;
  }
  const date = Object.freeze({
    now: () => new Date(input.now), nowMillis: () => input.now, iso: text => valid(String(text)),
    unixSeconds: n => valid(Number(n) * 1000), unixMillis: n => valid(Number(n)),
    nextDailyReset: (zone, hour) => new Date(calc("nextDailyReset", input.now, String(zone), Number(hour))),
    addMonths(from, months, zone) {
      if (!(from instanceof Date) || !Number.isFinite(from.getTime()) || !Number.isInteger(months) || typeof zone !== "string")
        throw new TypeError("addMonths requires a valid Date, integer month offset, and IANA time zone");
      return new Date(calc("addMonths", from.getTime(), months, zone));
    },
  });

  function number(value, options = {}) {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(n);
    const most = options.maximumFractionDigits ?? 3, least = options.minimumFractionDigits ?? 0;
    if (!Number.isInteger(most) || !Number.isInteger(least) || least < 0 || most < least || most > 20)
      throw new RangeError("invalid fraction digit range");
    let [whole, fraction = ""] = Math.abs(n).toFixed(most).split(".");
    while (fraction.length > least && fraction.endsWith("0")) fraction = fraction.slice(0, -1);
    return (n < 0 ? "-" : "") + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction && "." + fraction);
  }
  const format = Object.freeze({
    number,
    currency: (value, code) => calc("currency", Number(value), String(code), 0),
    usd: value => (Number(value) < 0 ? "-$" : "$") + number(Math.abs(Number(value)), {minimumFractionDigits: 2, maximumFractionDigits: 2}),
    monthDay(value) {
      const d = valid(value);
      return "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()] + " " + d.getDate();
    },
  });

  const html = Object.freeze({
    metaContent(page, name) {
      for (const tag of String(page).match(/<meta\b[^>]*>/gi) ?? []) {
        const named = tag.match(/\b(?:name|property)\s*=\s*["']([^"']*)["']/i);
        const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
        if (content && named?.[1].toLowerCase() === String(name).toLowerCase()) return content[1];
      }
      return null;
    },
    matchFirst(page, pattern, flags = "") {
      const found = new RegExp(String(pattern), String(flags)).exec(String(page));
      return found ? found[1] ?? (found.length > 1 ? null : found[0]) : null;
    },
  });
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const jwt = Object.freeze({decode(token) {
    const part = String(token).split(".")[1];
    if (part === undefined) throw new TypeError("JWT must contain a payload segment");
    let bits = 0, held = 0, escaped = "";
    for (const c of part.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "")) {
      const value = letters.indexOf(c);
      if (value < 0) throw new TypeError("invalid base64url data");
      bits = ((bits << 6) | value) & 0xffff;
      held += 6;
      if (held >= 8) { held -= 8; escaped += "%" + ((bits >> held) & 255).toString(16).padStart(2, "0"); }
    }
    return JSON.parse(decodeURIComponent(escaped));
  }});

  const cache = Object.freeze({
    get(key) {
      const kept = cached.get(String(key));
      return kept && kept.until > Date.now() ? kept.value : undefined;
    },
    set(key, value, seconds) {
      if (Number(seconds) > 0) cached.set(String(key), {value, until: Date.now() + Math.min(Number(seconds), 86400) * 1000});
    },
  });

  function bytes(text) {
    let n = 0;
    for (const c of text) { const code = c.codePointAt(0); n += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4; }
    return n;
  }
  function storable(key) {
    if (!input.stores) throw new Error("persistent storage is not declared");
    if (typeof key !== "string" || !key || bytes(key) > 128) throw new TypeError("storage key must contain 1-128 UTF-8 bytes");
  }
  const storage = Object.freeze({
    get(key) { storable(key); return stored.get(key) ?? null; },
    set(key, value) {
      storable(key);
      if (typeof value !== "string") throw new TypeError("storage value must be a string");
      const next = new Map(stored).set(key, value);
      let size = 0;
      for (const [k, v] of next) size += bytes(k) + bytes(v);
      if (next.size > 64 || bytes(value) > 16384 || size > 65536) throw new RangeError("storage exceeds its entry or UTF-8 byte limits");
      if (Object.values(input.secrets).some(secret => secret.length >= 8 && value.includes(secret))) throw new Error("a key does not belong in stored values");
      if (stored.get(key) !== value) { stored = next; changed = true; }
    },
    remove(key) { storable(key); if (stored.delete(key)) changed = true; },
  });

  function log(...values) {
    if (logged.length < 100) logged.push(values.map(value => {
      if (typeof value === "string") return value;
      try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
    }).join(" ").slice(0, 500));
  }

  function context() {
    const reads = (declared, values, kind) => key => {
      if (!declared.includes(String(key))) throw new Error(`${kind} setting '${key}' is not declared`);
      return Object.hasOwn(values, key) && values[key] || null;
    };
    const {settings, secrets} = input;
    return Object.freeze({
      settings: Object.freeze({...settings, get: reads(input.plain, settings, "plain"), getSecret: reads(input.secure, secrets, "secret")}),
      setting: key => settings[key] ?? null,
      http, fail, date, format, html, jwt, cache, storage, log,
      env: Object.freeze({timeZone: input.timeZone}),
      finiteNumber(value) {
        const n = typeof value === "string" && value.trim() ? Number(value) : value;
        return Number.isFinite(n) ? n : undefined;
      },
      pct(used, limit) {
        const [u, l] = [Number(used), Number(limit)];
        return Number.isFinite(u) && Number.isFinite(l) && l > 0 ? Math.min(100, Math.max(0, u / l * 100)) : 100;
      },
      amountFromPercent: (percent, limit) => Number(percent) / 100 * Number(limit),
      isDetailLabel: value => typeof value === "string" && value.trim() !== "" && value.trim().length <= 120 && !/[\p{Cc}\p{Cf}]/u.test(value.trim()),
    });
  }

  Object.defineProperty(globalThis, "defineProvider", {value: defineProvider});
  return {
    manifest: () => JSON.stringify(provider),
    // Runs again after a failure that is worth one more try. The cache and stored values stay.
    start(text) {
      const first = input === undefined;
      input = JSON.parse(text);
      if (first) stored = new Map(Object.entries(input.values));
      answer = undefined;
      waiting.length = 0;
      open.clear();
      const ctx = context();
      new Promise(resolve => resolve(provider.fetchUsage(ctx))).then(data => { answer = {data}; }, error => {
        answer = {failure: failures.get(error) ?? {}};
        if (!failures.has(error)) log("Error:", String(error?.message ?? error));
      });
    },
    next() {
      if (answer) return JSON.stringify(answer);
      return JSON.stringify({calls: waiting.splice(0).map(call => {
        open.set(++last, call);
        return {id: last, ...call.call};
      })});
    },
    respond(text) {
      const {id, reply, error} = JSON.parse(text);
      const call = open.get(id);
      if (!call) return;
      open.delete(id);
      if (error) {
        const {message, kind, retryAfter, ...details} = error;
        return call.reject(classified(kind, message, retryAfter, details));
      }
      if (call.json) {
        try { reply.json = JSON.parse(reply.bodyText); } catch { return call.reject(classified("parse-failure", "The response was not valid JSON.")); }
      }
      call.resolve(reply);
    },
    kept: () => JSON.stringify({log: logged, values: changed ? Object.fromEntries(stored) : undefined}),
  };
}
