// A plugin's SVG icon, reduced to plain shapes. The rules are CodexBar's (ProviderPluginIconSVG.swift).
// The result is written anew from what was understood here, so macOS never reads the plugin's own text.
const ELEMENTS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "title", "desc"]);
const ATTRIBUTES = new Set(["xmlns", "version", "id", "viewBox", "width", "height", "fill", "fill-rule", "clip-rule", "opacity",
  "fill-opacity", "transform", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points", "stroke",
  "stroke-width", "stroke-linecap", "stroke-linejoin"]);
const NAMESPACE = "http://www.w3.org/2000/svg";
const LARGEST = 4096;
const TOKEN = /<(\/?)([a-z]+)((?:\s+[A-Za-z][A-Za-z0-9-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y;

function allowed(name, value) {
  if (name === "xmlns") return value === NAMESPACE;
  if (/url/i.test(value)) return false;
  if (name === "fill" || name === "stroke") return /^(?:[A-Za-z]+|#[0-9A-Fa-f]{3,8}|rgba?\([0-9.%,\s]+\))$/.test(value.trim());
  return /^[a-zA-Z0-9 .,#%+()\t\n\r-]*$/.test(value);
}
const length = value => /^\s*[0-9.eE+-]+\s*$/.test(value) && Number(value) > 0 && Number(value) <= LARGEST;
function bounded(attributes) {
  const has = name => attributes.has(name);
  if (has("width") !== has("height")) return false;
  for (const name of ["width", "height"]) if (has(name) && !length(attributes.get(name).replace(/px\s*$/i, ""))) return false;
  if (!has("viewBox")) return has("width");
  const parts = attributes.get("viewBox").split(/[\s,]+/).filter(Boolean);
  return parts.length === 4 && parts.every(x => Number.isFinite(Number(x))) && length(parts[2]) && length(parts[3]);
}

/** The icon as safe SVG, or "" when anything in it is not a plain shape. */
export function safeSvg(given) {
  if (typeof given !== "string" || Buffer.byteLength(given) > 8192) return "";
  const text = given.trim().replace(/^<\?xml\s[^?<>]*\?>/, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  // Entities could spell out what the rules below forbid.
  if (/[&\0]/.test(text)) return "";
  const open = [];
  let out = "", ended = false;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const found = TOKEN.exec(text);
    if (!found) return "";
    const [, closing, name, list, empty, words] = found;
    const silent = open.some(x => x === "title" || x === "desc");
    if (words !== undefined) {
      if (!silent && words.trim()) return "";
      continue;
    }
    if (ended || !ELEMENTS.has(name)) return "";
    const hidden = silent || name === "title" || name === "desc";
    if (closing) {
      if (list || empty || open.pop() !== name) return "";
      if (!hidden) out += `</${name}>`;
      ended = open.length === 0;
      continue;
    }
    if (open.length === 0 && name !== "svg") return "";
    const attributes = new Map();
    for (const [, key, double, single] of list.matchAll(/([A-Za-z][A-Za-z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const value = double ?? single;
      if (attributes.has(key) || !ATTRIBUTES.has(key) || !allowed(key, value)) return "";
      attributes.set(key, value);
    }
    if (name === "svg" && !bounded(attributes)) return "";
    if (open.length === 0) attributes.set("xmlns", NAMESPACE);
    if (!hidden) out += `<${name}${[...attributes].map(([key, value]) => ` ${key}="${value}"`).join("")}${empty ? "/" : ""}>`;
    if (empty) ended = open.length === 0; else open.push(name);
  }
  return ended ? out : "";
}
