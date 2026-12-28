// Finds C structs that Blood would pass to macOS by address. An extern function gets a struct by value only with `move`;
// without it macOS reads leftover registers, which looks fine until it crashes.
import { readdirSync, readFileSync } from "node:fs";

const files = readdirSync("src", { recursive: true }).filter((f) => f.endsWith(".blood")).map((f) => "src/" + f);
const text = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
const structs = new Set();
for (const s of text.values()) for (const m of s.matchAll(/@repr\(C\)[^\n]*\n(?:\s*@[^\n]*\n)*\s*(?:pub |priv )?struct (\w+)/g)) structs.add(m[1]);
let bad = 0;
for (const [file, s] of text) for (const block of s.matchAll(/extern service \w+[^{]*\{\n([\s\S]*?)\n\}/g)) {
  const first = s.slice(0, block.index).split("\n").length;
  block[1].split("\n").forEach((line, i) => {
    // A block is passed by its address.
    if (line.endsWith("// by address")) return;
    const args = line.match(/\bfn \w+\((.*)\)/)?.[1] ?? "";
    for (const m of args.matchAll(/(?:^|, )((?:move |mut )?)(\w+): (?:\w+\.)*(\w+)(?=,|$)/g))
      if (structs.has(m[3]) && !m[1]) { console.error(`${file}:${first + 1 + i}: ${m[2]}: ${m[3]} needs move`); bad++; }
  });
}
if (!structs.has("Rect")) { console.error("found no C structs: the pattern is out of date"); bad++; }
process.exit(bad ? 1 : 0);
