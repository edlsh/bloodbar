# Local provider plugins

Use this CLI for a provider BloodBar doesn't know. It is separate from background refresh. Plugins run only when you request them, not when the menu opens or a client asks the dashboard for data.

Install a supported Node.js LTS release (22.13+ for TypeScript) in `/usr/bin`, `/opt/homebrew/bin` or `/usr/local/bin`. No npm install is needed with a packaged app. Put one file per plugin in `~/.config/bloodbar/providers/`, or under `$BLOODBAR_HOME/providers/`. The filename must be its lowercase manifest ID plus `.js` or `.ts`. Use only files you own, without symlinks or write permission for other users.

Example `acme-usage.js`, using CodexBar's `defineProvider` format. Replace the example origin and field names with the service's real API:

```js
defineProvider({
  id: "acme-usage",
  name: "Acme Usage",
  endpoints: ["https://api.example.com"],
  auth: {type: "bearer", secret: "API_KEY"},
  settings: [{key: "API_KEY", type: "secure"}],
  async fetchUsage(ctx) {
    const {json} = await ctx.http.getJSON("https://api.example.com/v1/usage");
    return {primary: {usedPercent: json.used_percent, resetsAt: json.resets_at}};
  }
});
```

```sh
bloodbar plugins list --json
bloodbar plugins inspect acme-usage
# Review the actual source, auth header and every network origin before approving.
bloodbar plugins approve acme-usage DIGEST_FROM_INSPECT
# Supply the value through stdin, never as an argument.
bloodbar plugin secret set acme-usage API_KEY < /path/to/private/key-file
bloodbar plugins fetch acme-usage --pretty
bloodbar plugin secret unset acme-usage API_KEY
bloodbar plugins disable acme-usage
```

Approval pins the source and declared permissions. Replacing either invalidates approval and access to the saved key. Remove the key before removing the plugin file. For temporary use you can set `BLOODBAR_PLUGIN_10_ACME_USAGE_API_KEY`. The number is the ID length; the setting name keeps its original case. For declared plain settings, create a sibling `acme-usage.json` with string values; the plugin sees only those settings via `ctx.settings`.

## Boundaries

- Scripts run in a separate QuickJS WebAssembly context with no Node globals, imports, file access, browser cookies or shell. A separate, short-lived Node process hosts the engine; it receives no inherited user environment. A plugin can read and return data from its approved endpoints. Only approve code and services you trust.
- Fixed HTTPS origins only, plus explicit unauthenticated HTTP on `127.0.0.1`. No redirects. DNS is resolved and pinned to public IPv4 addresses. Authentication requires a single HTTPS origin and one secure setting. The host attaches `bearer`, `x-api-key`, `authorization-scheme` or custom `X-…` headers; the plugin never receives the key directly.
- The supported subset includes `ctx.http.get`, `getJSON`, `post`, `postJSON`, `checkStatus`, `ctx.date` conversions, plain settings, `http-status`, primary through tertiary limits, cost and simple detail rows. No persistent storage, browser or credential APIs. TypeScript must use erasable syntax. Each fetch returns a BloodBar report as JSON.
- Maximum 1 MiB source, 16 MiB guest heap, eight requests and 1 MiB per response. Timeouts and provider errors give generic failures without printing plugin exceptions or provider replies.
