# Local provider plugins

Use a plugin for a provider BloodBar doesn't know. You install and approve it in the terminal, and can then show it in the Mac menu. A plugin runs only after you approved it: when you fetch it, when you click Refresh, and at every refresh if you turn that on. Neither opening the menu nor a client that asks the dashboard runs one.

Install Node.js 18 or newer (22.13 or newer for TypeScript) in `/usr/bin`, `/opt/homebrew/bin` or `/usr/local/bin`. No npm install is needed with a packaged app. Put one file per plugin in `~/.config/bloodbar/providers/`, or under `$BLOODBAR_HOME/providers/`. The filename must be its lowercase manifest ID plus `.js` or `.ts`. Use only files you own, without symlinks or write permission for other users.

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

Approval pins the source, the declared permissions and the server addresses. Changing any of them invalidates the approval and access to the saved keys. Stored values stay after `disable`, and another plugin with the same ID can read them once you approve it. `bloodbar plugins forget ID` deletes them together with the approval and all saved keys of the plugin, also when the plugin file is already gone. The files in `providers` stay. If the Keychain is locked, the command says that the keys are still there and how to remove them later: `bloodbar plugin secret unset ID KEY`, which also works when the plugin file is gone or damaged. For temporary use you can set `BLOODBAR_PLUGIN_10_ACME_USAGE_API_KEY`. The number is the ID length; the setting name keeps its original case. For declared plain settings, create a sibling `acme-usage.json` with string values; the plugin sees only those settings via `ctx.settings.get`.

If a plugin fails, `bloodbar plugins fetch acme-usage --log` also prints what it wrote with `ctx.log`, and its own error.

## In the menu

```sh
bloodbar plugins show acme-usage                # asked when you click Refresh
bloodbar plugins show acme-usage --background   # asked at every refresh, too
bloodbar plugins hide acme-usage
```

An approved plugin gets a tile and a page like a provider. Its page says "Plugin" and its ID, and its tile and the list of who spent say "Plugin", because a plugin can call itself anything, and its own error messages begin with "The plugin says:". If a check fails, the last figures stay with the reason. The menu has room for 16 plugins. Two run at a time, apart from the providers, so a slow one delays nobody. One that takes too long is asked less often in the background, down to once an hour, until it answers again.

Dollar costs in `costUsage` count in the spending overview. If BloodBar already reads the same service, its costs count twice there. A day after today counts as today when it is tomorrow, and not at all when it is later. An entry with `cost: null` has no known price. Very long answers keep the eight models that cost the most and add up the others as "Other".

With "Hide personal information" on, the menu shows a plugin's figures without its own titles, details, models and messages, because only its author knows which of them name a person.

A plugin can bring its own look: `icon: {monogram: "AC", tint: "#336699", svg: "<svg …>"}`. The SVG may have plain shapes only, as in [CodexBar's rules](https://github.com/steipete/CodexBar/blob/v0.88.3/docs/plugins.md#manifest-reference), and up to 8 KB. Otherwise its letters show.

If you change a plugin, or another program does, it disappears from the menu until you approve and show it again. The list is in `plugins.json`, because older versions of BloodBar refuse a `config.json` with a provider they don't know.

Plugins are not in the widgets, the quota feed, the web dashboard, notifications, hooks or the Linux window.

## A server address from a setting

A plugin for a service that you run yourself can leave its address to you:

```js
endpoints: [{setting: "BASE_URL", policy: "https-or-private-network-http"}],
settings: [{key: "BASE_URL", type: "plain"}],
```

| Policy | What you can enter |
| --- | --- |
| `https` | HTTPS addresses |
| `https-or-loopback-http` | also HTTP on this computer, for plugins without `auth` |
| `https-or-private-network-http` | also HTTP on this computer, in your own network and for `.local` names |

Enter the address in `acme-usage.json`, then inspect and approve the plugin. An address on this computer, a bare IP address or a `.local` name is listed under `localEndpoints`. Repeat each of them when you approve:

```sh
bloodbar plugins approve acme-usage DIGEST_FROM_INSPECT http://192.168.1.20:8080
```

With plain HTTP, others in the same network can read the key.

## Several keys

The key named in `auth` is attached by the host, and the plugin never sees it: `ctx.settings.getSecret` returns a placeholder for it. A plugin can read every other setting of type `secure` that it declares. `inspect` lists these under `readableKeys`. A plugin can send them only to its approved addresses, so approve it only if you trust what it does with them. It never gets a key of another plugin or provider. `approve` says which keys the plugin reads itself, and where the one in `auth` goes.

## What a plugin can use

- **Requests:** `ctx.http.get`, `getJSON`, `post` and `postJSON` with a JSON body or `form`, `getWithOptional`, `checkStatus`, `timeoutSeconds`, `retryPolicy: "transientIdempotent"`. Several requests can run at the same time. If a service answers with 408, 429, 500, 502, 503 or 504, BloodBar runs the plugin once more, so a POST can be sent a second time. With the capability `http-status` the plugin gets such answers and decides itself.
- **Settings:** `ctx.settings.get`, `getSecret`.
- **Dates and numbers:** `ctx.date` with `nextDailyReset` and `addMonths`, `ctx.format`, `ctx.pct`, `amountFromPercent`, `finiteNumber`, `isDetailLabel`, `ctx.env.timeZone`.
- **Text:** `ctx.html`, `ctx.jwt.decode`, which doesn't verify the signature, and `ctx.log`.
- **Memory:** `ctx.cache` lasts for one run. `ctx.storage` keeps values between runs and needs the capability `persistent-storage`: at most 64 values, 16 KiB each and 64 KiB together, in `plugin-storage/ID.json`. They are not encrypted. BloodBar does not store a key of 8 or more characters as it is, but it cannot recognize a shorter one or one that the plugin rewrote.
- **Failures:** `ctx.fail`. Its message is shown. For any other error you see only that the plugin stopped.

The answer can have `primary` through `tertiary`, `extraWindows`, `cost`, `costUsage`, `identity`, `subscriptionRenewsAt`, `subscriptionExpiresAt`, `dataConfidence` and `details` with progress, severity and charts, as in [CodexBar's format](https://github.com/steipete/CodexBar/blob/v0.88.3/docs/plugins.md#snapshot-result). `iconProvider` and `menuBarItems` are ignored. An answer with an amount, a count, a chart value or a sum of costs above 2 × 10¹⁹ is refused, because the menu could not draw it.

## Boundaries

- Scripts run in a separate QuickJS WebAssembly context with no Node globals, imports, file access, browser cookies or shell. A separate, short-lived Node process hosts the engine; it receives no inherited user environment. A plugin can read and return data from its approved addresses. Only approve code and services you trust.
- Addresses in the source are HTTPS origins, plus HTTP on `127.0.0.1` for plugins without `auth`. No redirects. DNS is resolved once per request and pinned; only an address that you entered may be in a private network. Behind [a proxy](../README.md#behind-a-proxy) the proxy looks up the name instead, so BloodBar can’t see whether it is private. The certificate still has to be right for that name. HTTP never goes through a proxy. A plugin with `auth` sends that key to every address it declares, so check all of them.
- The host attaches `bearer`, `x-api-key`, `authorization-scheme` or a custom header. If a service repeats that key in the headers or the body of its answer, the answer is refused. A key that the service encodes, for example as Base64, is not noticed. Keys that the plugin reads itself are not looked for in answers. BloodBar keeps them out of the plugin's figures, log and stored values only as they are and from 8 characters on. A plugin that rewrites a key can get it past that.
- TypeScript must use erasable syntax. Browser sign-ins are not supported yet.
- Maximum 1 MiB source, 64 MiB of memory for the script, 1 MiB per response, and 64 requests per run, including repeated and optional ones. A plugin that asks for more ends with an error and shows no figures from that run, also if its script catches errors.
- A run ends after 20 seconds. The script may calculate for 10 of them at a stretch, and has 5 to load. A script that is stuck inside one built-in function cannot be interrupted there; BloodBar then stops the whole process, after 45 seconds at most, or after 20 when it only reads the plugin.
