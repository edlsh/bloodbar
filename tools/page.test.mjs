// Runs the script of the web page against invented answers and a stand-in for the browser's document. It shows what the page writes, not
// how it looks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../src/app/serve_page.blood", import.meta.url), "utf8");
const script = /PAGE_JS: str = r#"([\s\S]*?)"#/.exec(source)[1];

class Style { setProperty(k, v) { this[k] = v; } }
class Element {
  constructor(tag) { Object.assign(this, { tag, children: [], attributes: {}, style: new Style(), listeners: {}, className: "", id: "", own: "", value: "", hidden: false }); }
  get classList() { return { add: (c) => { this.className = (this.className + " " + c).trim(); } }; }
  get textContent() { return this.own + this.children.map((c) => c.textContent).join(""); }
  set textContent(t) { this.own = String(t); this.children = []; }
  set innerHTML(_) { throw new Error("The page must write text, never HTML."); }
  get firstChild() { return this.children[0]; }
  get lastChild() { return this.children.at(-1); }
  setAttribute(k, v) { if (k === "class") this.className = v; else this.attributes[k] = String(v); }
  append(...all) { this.children.push(...all); }
  replaceChildren(...all) { this.children = all; }
  addEventListener(name, f) { this.listeners[name] = f; }
  focus() { this.page.activeElement = this; }
  *all() { for (const c of this.children) { yield c; yield* c.all(); } }
  querySelectorAll(tag) { return [...this.all()].filter((x) => x.tag === tag); }
}

/** Opens the page with these rows as the server's answers. `next` changes them, and `slow` has the IDs that get no answer in time. */
async function open(rows, settings = "a") {
  let slow = [];
  const fixed = Object.fromEntries(["note", "mode", "again", "out", "door", "token", "rows"].map((id) => [id, Object.assign(new Element("div"), { id })]));
  const page = {
    hidden: false, activeElement: null, addEventListener() {},
    createElement: (tag) => Object.assign(new Element(tag), { page }), createElementNS: (_, tag) => Object.assign(new Element(tag), { page }),
    getElementById: (id) => fixed[id] ?? [...fixed.rows.all()].find((x) => x.id === id) ?? null,
  };
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  const asked = [];
  const session = store();
  session.setItem("bloodbar.dashboardToken", "invented");
  vm.runInNewContext(script, {
    document: page, sessionStorage: session, localStorage: store(), setTimeout: () => 0, clearTimeout() {},
    fetch: async (path) => {
      asked.push(path);
      const id = new URLSearchParams(path.split("?")[1]).get("provider");
      if (slow.includes(id)) return { ok: false, status: 504 };
      const some = id ? rows.filter((r) => r.id === id) : rows.map(({ id, name, display }) => ({ id, name, display }));
      return { ok: true, json: async () => ({ host: {}, staleAfterSeconds: 180, ...(id ? {} : { settingsSince: settings }), providers: structuredClone(some) }) };
    },
  });
  const settle = async () => { for (let i = 0; i < 200 && !/^Updated/.test(fixed.note.textContent); i++) await new Promise((r) => setImmediate(r)); assert.match(fixed.note.textContent, /^Updated/); };
  await settle();
  const next = (now) => { ({ rows = rows, settings = settings, slow = slow } = now); };
  return { asked, next, note: () => fixed.note.textContent, door: fixed.door, out: fixed.out, cards: () => fixed.rows.children, again: async () => { fixed.again.listeners.click(); await settle(); }, page };
}
const row = (id, more) => ({ id, name: id, display: { accentColor: "#49A3B0", sortKey: 0 }, windows: [], ...more });
const icon = (card) => card.children[0].children[0].style.maskImage;

test("each card shows its provider's icon, also for an added account", async () => {
  const { cards } = await open([row("codex"), row("codex@1a2b3c4d5e6f")]);
  assert.deepEqual(cards().map(icon), ['url("/icons/codex.png")', 'url("/icons/codex.png")']);
});

test("an icon that would vanish in one appearance takes the text's colour there", async () => {
  const { cards } = await open([["a", "#FFFFFF"], ["b", "#111111"], ["c", "#CC7C5E"]].map(([id, accentColor], sortKey) => row(id, { display: { accentColor, sortKey } })));
  assert.deepEqual(cards().map((c) => c.className), ["pale", "deep", ""]);
});

test("a colour or an ID from the server cannot become a style of its own", async () => {
  const odd = 'a") b/../c';
  const { cards } = await open([["codex", "red;background:url(//other.example)"], ["claude", "#49A3B0;"], [odd, "#49A3B0"]].map(([id, accentColor], sortKey) => row(id, { display: { accentColor, sortKey } })));
  assert.deepEqual(cards().map((c) => c.style["--accent"]), [undefined, undefined, "#49A3B0"]);
  assert.equal(icon(cards()[2]), 'url("/icons/a%22)%20b%2F..%2Fc.png")');
});

test("the chart has every day, and says which costs leave requests out and why", async () => {
  const daily = [{ date: "2026-12-26", costUSD: 0 }, { date: "2026-12-27", costUSD: null, unpricedRequestCount: 1 }, { date: "2026-12-28", costUSD: 4, unpricedRequestCount: 1200, incompleteRequestCount: 1 }, { date: "2026-12-29", costUSD: 2 }];
  const { cards, asked } = await open([row("claude", { cost: { todayUSD: 2, last30DaysUSD: 6, last30DaysUnpricedRequestCount: 1201, last30DaysIncompleteRequestCount: 1, daily } })]);
  const days = cards()[0].querySelectorAll("g");
  assert.equal(days.length, 4);
  const said = days.map((g) => g.querySelectorAll("title")[0].textContent);
  assert.match(said[0], /: \$0\.00$/);
  assert.match(said[1], /: cost not known\. Not counted: 1 request without a known price\.$/);
  assert.match(said[2], /: over \$4\.00\. Not counted: 1,200 requests without a known price and 1 request that never finished\.$/);
  assert.deepEqual(days.map((g) => g.querySelectorAll("rect").filter((x) => x.className === "gap").length), [0, 1, 1, 0]);
  // The dearest day is the highest, and half of it is half as high.
  const high = days.map((g) => g.querySelectorAll("rect").filter((x) => !x.className && !("fill-opacity" in x.attributes)).map((x) => +x.attributes.height)[0] ?? 0);
  assert.deepEqual(high, [0, 0, 38, 19]);
  const text = cards()[0].textContent;
  assert.ok(text.includes("Today$2.00") && text.includes("Last 30 daysover $6.00") && text.includes("Not counted: 1,201 requests without a known price and 1 request that never finished."));
  assert.ok(asked.every((p) => p.startsWith("/dashboard/v1/snapshot")), "the costs must not need another scan");
  assert.ok(asked.every((p) => new URLSearchParams(p.split("?")[1]).get("page") === "1"), "the server must know that the page asks, because it hides names while the menu does");
});

test("a day whose cost is not known is not shown as zero in the chart", async () => {
  const { cards } = await open([row("codex", { cost: { todayUSD: null, last30DaysUSD: 2, daily: [{ date: "2026-12-28", costUSD: 2 }, { date: "2026-12-29", costUSD: null }] } })]);
  const said = cards()[0].querySelectorAll("g").map((g) => g.querySelectorAll("title")[0].textContent);
  assert.match(said[1], /: cost not known$/);
  assert.ok(!said[1].includes("$0.00"));
});
test("a cost with requests missing in it is rounded down", async () => {
  const cost = (n) => ({ todayUSD: 4.999, last30DaysUSD: 0.06 - 0.05, todayUnpricedRequestCount: n, last30DaysUnpricedRequestCount: n, daily: [{ date: "2026-12-29", costUSD: 4.999, unpricedRequestCount: n }] });
  const { cards } = await open([row("codex", { cost: cost(3) }), row("claude", { cost: cost(0) })]);
  const texts = cards().map((c) => c.textContent);
  // A sum in binary can be a little below the cent that it stands for.
  assert.ok(texts[0].includes("Todayover $4.99Last 30 daysover $0.01") && texts[0].includes(": over $4.99. Not counted: 3"));
  assert.ok(texts[1].includes("Today$5.00Last 30 days$0.01") && !texts[1].includes("over"));
});

test("less than a cent is not known either when requests are missing in it", async () => {
  const day = { date: "2026-12-29", costUSD: 0.004, unpricedRequestCount: 3 };
  const { cards } = await open([row("codex", { cost: { todayUSD: 0.004, last30DaysUSD: 0.004, todayUnpricedRequestCount: 3, last30DaysUnpricedRequestCount: 3, daily: [day] } }), row("claude", { cost: { todayUSD: 0.004, last30DaysUSD: 0.004, daily: [] } })]);
  assert.ok(cards()[0].textContent.includes("Todaynot knownLast 30 daysnot known") && !cards()[0].textContent.includes("over $"));
  assert.ok([...cards()[0].querySelectorAll("title")].some((x) => x.textContent.includes(": cost not known.")));
  assert.ok(cards()[1].textContent.includes("Today$0.00") && !cards()[1].textContent.includes("not known"));
});
test("logs that could not be read make only the whole sum too low, and the page says so", async () => {
  const note = "Some logs could not be read, so the total can be too low.";
  const { cards } = await open([row("grok", { cost: { todayUSD: 1, last30DaysUSD: 4.999, incomplete: true, note, daily: [] } }), row("muse", { cost: { todayUSD: null, last30DaysUSD: null, incomplete: true, note, daily: [] } })]);
  assert.ok(cards()[0].textContent.includes("Today$1.00Last 30 daysover $4.99" + note));
  assert.ok(cards()[1].textContent.includes("Todaynot knownLast 30 daysnot known" + note));
});
test("costs that are not known are not shown as zero", async () => {
  const { cards } = await open([row("codex", { cost: { todayUSD: null, last30DaysUSD: null, todayUnpricedRequestCount: 3, last30DaysUnpricedRequestCount: 3, daily: [{ date: "2026-12-29", costUSD: null, unpricedRequestCount: 3 }] } })]);
  assert.ok(cards()[0].textContent.includes("Todaynot knownLast 30 daysnot known") && cards()[0].querySelectorAll("svg").length === 0);
});

test("details are there on request, as text, and stay open when the page paints again", async () => {
  const pluginDetails = [{ title: "Details", rows: [{ label: "Rate limit", value: "20 a minute", amount: null }] }, { title: "Models", rows: [{ label: "<b>x</b>", value: null, amount: 1204 }] }];
  const web = await open([row("openrouter", { pluginDetails })]);
  const box = () => web.cards()[0].querySelectorAll("details")[0];
  assert.equal(box().open, false);
  assert.equal(box().textContent, "DetailsRate limit20 a minuteModels<b>x</b>1,204");
  box().open = true;
  web.page.activeElement = box().firstChild;
  const before = box();
  await web.again();
  assert.notEqual(box(), before);
  assert.ok(box().open && web.page.activeElement === box().firstChild);
  box().open = false;
  await web.again();
  assert.equal(box().open, false);
});

const quota = (usedPercent) => [{ kind: "session", label: "Session", usedPercent }];
test("after a change of the settings, no card keeps what it showed before, even when the provider is slow", async () => {
  const mail = { accountEmail: "ada@example.com" };
  const cases = [
    // Account 2 is removed, and account 3 gets its number. Then a new account does, so that not even the list of IDs changes.
    ["claude@2", [row("claude@2", { windows: quota(10) }), row("claude@3", { windows: quota(70) })], [row("claude@2", { windows: quota(70) })]],
    ["claude@2", [row("claude@2", { windows: quota(10) })], [row("claude@2", { windows: quota(70) })]],
    // The same with all accounts in one card, whose ID never changes.
    ["claude", [row("claude", { accounts: [10, 70].map((n, i) => ({ id: "bloodbar:claude@" + (i + 2), label: "Account " + (i + 2), windows: quota(n) })) })], [row("claude")]],
    // The user starts to hide personal information.
    ["claude", [row("claude", { identity: mail, windows: quota(10) })], [row("claude", { windows: quota(10) })]],
  ];
  for (const [slow, before, after] of cases) {
    const web = await open(before);
    assert.match(web.cards()[0].textContent, /90% left/);
    web.next({ rows: after, settings: "b", slow: [slow] });
    await web.again();
    assert.equal(web.cards()[0].textContent, slow + "Still waiting for an answer.");
  }
});

test("while the settings stay the same, a card keeps its figures until the next answer", async () => {
  const web = await open([row("claude@2", { windows: quota(10) })]);
  web.next({ slow: ["claude@2"] });
  await web.again();
  assert.match(web.cards()[0].textContent, /Still waiting for an answer\..*90% left/);
});

test("the page calls the access key by the name of its field", async () => {
  const label = /<label for="token">([^<]*)<\/label>/.exec(source)[1];
  const said = [...script.matchAll(/(?:door\(true, |sign_out\()'([^']*)'/g)].map((m) => m[1]).filter((x) => x !== "Signed out.");
  assert.equal(said.length, 2);
  for (const x of said) assert.ok(x.includes(label.toLowerCase()) && !/token/i.test(x), x);
});

test("a window that a used-up longer one blocks has nothing left, until that one starts again", async () => {
  const later = (hours) => new Date(Date.now() + hours * 3600000 + 60000).toISOString();
  const windows = [{ kind: "session", label: "Session", usedPercent: 20, remainingPercent: 80, resetAt: later(2), blocked: true, blockedUntil: later(50) }, { kind: "weekly", label: "Weekly", usedPercent: 100, remainingPercent: 0, resetAt: later(50) }];
  const { cards } = await open([row("codex", { windows }), row("claude", { windows: [{ ...windows[0], blocked: undefined, blockedUntil: undefined }] }), row("kimi", { windows: [{ ...windows[0], blockedUntil: undefined }] })]);
  const [blocked, free, unknown] = cards().map((c) => c.textContent);
  assert.ok(blocked.includes("Session0% leftResets in 2d 2h") && !blocked.includes("80%"));
  assert.ok(free.includes("Session80% leftResets in 2h"));
  // Nobody knows when, so it does not name the wrong time.
  assert.ok(unknown.includes("Session0% left") && !unknown.includes("Resets"));
});

test("an account's forecast is left out while a longer window blocks that one", async () => {
  const pace = { primary: { willLastToReset: false, summary: "Runs out in 1h" }, secondary: { willLastToReset: false, summary: "Runs out on Friday" } };
  const session = { kind: "session", label: "Session", usedPercent: 60, remainingPercent: 40 };
  const weekly = { kind: "weekly", label: "Weekly", usedPercent: 100, remainingPercent: 0 };
  const account = (id, blocked) => ({ id, label: id, identity: {}, pace, windows: [{ ...session, blocked }, weekly] });
  const { cards } = await open([row("codex", { accounts: [account("a", true), account("b", undefined)] })]);
  const text = cards()[0].textContent;
  assert.equal(text.split("Runs out in 1h").length, 2, "only the account whose session is not blocked");
  assert.ok(text.indexOf("Runs out in 1h") > text.lastIndexOf("Session"));
  assert.equal(text.split("Runs out on Friday").length, 3);
});
