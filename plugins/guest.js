// Runs entirely inside QuickJS. Only JSON crosses the process host boundary.
(() => {
  let provider, current, answer;
  const waiting = [];
  const request = (method, json, url, options = {}) => new Promise((resolve, reject) => {
    waiting.push({call: {method, url, options}, receive(result) {
      if (!result) return reject(new Error("Request refused"));
      if (json) result.json = JSON.parse(result.bodyText);
      resolve(result);
    }});
  });
  const http = {
    getJSON: (url, opts) => request("GET", true, url, opts),
    get: (url, opts) => request("GET", false, url, opts),
    postJSON: (url, opts) => request("POST", true, url, opts),
    post: (url, opts) => request("POST", false, url, opts),
    checkStatus(code) { if (code < 200 || code >= 300) throw new Error("HTTP error"); },
  };
  function defineProvider(p) {
    if (provider || typeof p.fetchUsage !== "function") throw new Error("Expected a provider");
    provider = p;
  }
  const fail = {};
  for (const name of ["missingCredential", "authenticationExpired", "permissionDenied",
                       "rateLimited", "providerUnavailable", "parseFailure", "networkFailure", "apiFailure"]) {
    fail[name] = () => new Error(name);
  }
  const date = {
    now: () => new Date(), nowMillis: () => Date.now(), iso: s => new Date(s),
    unixSeconds: n => new Date(n * 1000), unixMillis: n => new Date(n),
  };
  const entry = {
    manifest: () => JSON.stringify(provider),
    start(settings) {
      const ctx = {settings, setting: key => settings[key] ?? null, http, fail, date, log() {}};
      Promise.resolve(provider.fetchUsage(ctx)).then(data => { answer = {snapshot: data}; },
                                                    () => { answer = {failed: true}; });
    },
    next() {
      if (answer) return JSON.stringify(answer);
      current = waiting.shift();
      return JSON.stringify(current ? {call: current.call} : {failed: true});
    },
    respond(result) { current.receive(result); },
  };
  Object.defineProperties(globalThis, {
    defineProvider: {value: defineProvider},
    bloodbar: {value: Object.freeze(entry)},
  });
})();
