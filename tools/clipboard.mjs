// Refuses tests and hidden previews that can reach the clipboard of whoever runs them, or save a preference. macOS has one service for all
// clipboards, so the sandbox of tools/test.sh cannot tell the user's from a test's own, and the previews run outside of it. This reads the
// source instead: it starts at macOS's own names, such as `generalPasteboard`, and follows the calls by name, also through a function that
// takes the user's clipboard when its caller names no other.
// It misses a click or key that AppKit itself delivers, a function that is passed on without being called, and C code.
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// What these C functions and Objective-C methods are called in Blood is in a service.
const NATIVE = "generalPasteboard|pasteboardWithName:|PasteboardCreate|set(?:Frame)?AutosaveName:|NSUserDefaults|CFPreferences\\w*";
const DIRECT = new RegExp(`${NATIVE}|\\bpbcopy\\b|\\bpbpaste\\b|\\bscreencapture\\b|/usr/bin/defaults\\b|\\bdefaults (?:write|delete|import|rename)\\b`, "g");
const HEAD = /^(?:@\w+(?:\([^)]*\))? +)*(?:pub |priv )?(?:shareable )?(?:extern )?(fn|test|layer|service) +("[^"]*"|[\w.#]+)/;
// Every program next to the app is a tool for developers.
const isTestFile = (file, text) => /_tests\.blood$|preview/.test(file) || (!/^(app|host|providers)\//.test(file) && /^(?:pub )?fn main\(/m.test(text));

/** The parts of a file, each from one function, test, layer or service to the next. Comments become empty lines. */
function parts(file, text) {
  const found = [], tests = isTestFile(file, text);
  text.split("\n").forEach((line, i) => {
    const code = line.replace(/^\s*\/\/.*/, "");
    const head = code.match(HEAD);
    if (head) found.push({ file, kind: head[1], name: head[2], first: i + 1, lines: [], test: tests || head[1] === "test" });
    if (!found.length) found.push({ file, kind: "", name: "", first: i + 1, lines: [], test: tests });
    found.at(-1).lines.push(code);
  });
  return found.map((p) => ({ ...p, body: p.lines.join("\n") }));
}

/** The arguments of a call whose bracket opens at `from`. */
function given(text, from) {
  const all = [""];
  for (let i = from + 1, depth = 0; i < text.length; i++) {
    const c = text[i];
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c) && depth-- === 0) break;
    if (c === "," && depth === 0) all.push(""); else all[all.length - 1] += c;
  }
  return all.map((x) => x.trim());
}

/** Every call in a part and every layer that it names, with its place. `spaces` are the namespaces, which a name can have before it. */
function calls(p, spaces) {
  const found = [];
  for (const m of p.body.matchAll(/(?<![\w.])((?:\w+\.)*)([a-z_]\w*)(?:\(| \{(?= ?(?:[\w, ()]+ => |$)))|(?<![\w.])((?:\w+\.)*)(\w+)\(|\.(\w+)\(|(?<![\w.])([A-Z]\w*(?:\.[A-Z]\w*)*)(?![\w.(])/gm)) {
    // Its own head is no call.
    const before = p.body.slice(0, m.index);
    if (/\b(?:fn|layer|service) +$/.test(before)) continue;
    // In `for x in all {` the block belongs to the loop. Blood wants brackets around a call with a block there.
    if (m[2] && m[0].endsWith("{") && /\b(?:for|if|while|match)\b[^{}\n]*$/.test(before)) continue;
    const owners = (m[1] ?? m[3] ?? "").split(".").filter((x) => x && !spaces.has(x));
    const name = m[6] ?? m[5] ?? m[4] ?? m[2];
    // `Canvas.clipboard(` is that one, `x.clipboard(` can be the method of any type.
    const names = m[6] ? [name] : m[5] || (owners.length && /^[a-z_]/.test(owners.at(-1))) ? [`.${name}`] : [[...owners, name].join("."), ...(owners.length ? [`.${name}`] : [])];
    found.push({ names, at: m.index, open: m.index + m[0].length - 1 });
  }
  return found;
}

/** `files` has the text of each source file by its name. Gives the lines of tests and previews that can reach the user's clipboard or preferences. */
export function reaching(files) {
  const spaces = new Set(Object.values(files).flatMap((text) => [...text.matchAll(/^namespace (\w+)/gm)].map((m) => m[1])));
  const all = Object.entries(files).flatMap(([file, text]) => parts(file, text));
  for (const p of all) p.calls = calls(p, spaces);
  // A way there, and which of its arguments can name another clipboard, or -1.
  const known = new Map();
  const learn = (p, spare) => {
    known.set(p.name, spare);
    // A method is called on a value. A layer's name also has a point.
    if (p.kind === "fn" && p.name.includes(".")) known.set(`.${p.name.split(".").at(-1)}`, spare);
  };
  const reaches = (p) => p.calls.filter((c) => c.names.some((n) => known.has(n) && !(known.get(n) >= 0 && /^\.Some\(/.test(given(p.body, c.open)[known.get(n)] ?? ""))));
  for (const p of all) {
    if (p.kind === "service") for (const m of p.body.matchAll(new RegExp(`"(?:${NATIVE})"\\)?\\s*fn (\\w+)|fn (\\w+)\\([^\\n]*= "(?:${NATIVE})"`, "g"))) known.set(`${p.name}.${m[1] ?? m[2]}`, -1);
    if ((p.kind === "fn" || p.kind === "layer") && !p.test && p.body.search(DIRECT) >= 0) learn(p, -1);
  }
  for (let grown = true; grown;) {
    grown = false;
    for (const p of all) {
      if (p.test || known.get(p.name) === -1 || (p.kind !== "fn" && p.kind !== "layer")) continue;
      const at = reaches(p);
      if (!at.length) continue;
      // `board ?? Canvas.clipboard(...)` takes the user's clipboard only when the caller names no other.
      const spare = at.length === 1 && p.kind === "fn" ? p.body.slice(0, at[0].at).match(/\b(\w+) \?\? $/)?.[1] : undefined;
      const place = spare ? given(p.body, p.body.indexOf("(")).findIndex((x) => x.startsWith(`${spare}:`)) : -1;
      // A second way can turn up later, and then another clipboard no longer helps.
      if (known.get(p.name) === place) continue;
      learn(p, place);
      grown = true;
    }
  }
  const bad = new Set();
  for (const p of all) {
    if (!p.test) continue;
    for (const at of [...reaches(p).map((c) => c.at), ...[...p.body.matchAll(DIRECT)].map((m) => m.index)]) bad.add(`${p.file}:${p.first + p.body.slice(0, at).split("\n").length - 1}`);
  }
  return { bad: [...bad].sort(), ways: [...known.keys()].sort() };
}

export function sources(folder) {
  return Object.fromEntries(readdirSync(folder, { recursive: true }).filter((f) => f.endsWith(".blood")).map((f) => [f, readFileSync(join(folder, f), "utf8")]));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { bad } = reaching(sources(fileURLToPath(new URL("../src", import.meta.url))));
  if (bad.length) {
    console.error("These lines of tests or previews can reach your own clipboard or save a preference. No test ran.");
    console.error("Use a clipboard made with pasteboardWithUniqueName, and save nothing with NSUserDefaults or the name of a window.");
    for (const line of bad) console.error(`  src/${line}`);
    process.exit(1);
  }
}
