// What a plugin declares, checked, with the addresses that the user entered filled in.
import net from "node:net";
import {safeSvg} from "./svg.mjs";

/** A reason in our own words, which is safe to show. Any other error stays generic. */
export class Refusal extends Error {}
export function requireThat(ok, why = "Invalid or unsupported plugin") {
  if (!ok) throw new Refusal(why);
}
export function checkedText(value, cap = 128) {
  requireThat(typeof value === "string" && value.length > 0 && value.length <= cap && !/[\p{Cc}\p{Cf}]/u.test(value));
  return value;
}

export function parsed(raw) {
  let url;
  try { url = new URL(checkedText(raw, 4096)); } catch { throw new Refusal("Invalid address"); }
  requireThat(["https:", "http:"].includes(url.protocol) && !url.username && !url.password && !url.hash, "Invalid address");
  return url;
}
/** Headers that belong to the connection or to a browser, not to a plugin. */
export const reserved = name => !/^[a-z0-9-]{1,64}$/.test(name) ||
  /^(host|cookie2?|connection|content-(length|type)|transfer-encoding|accept-encoding|upgrade|te|trailer|expect|keep-alive|proxy-.*)$/.test(name);
const bare = url => url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");

const own = new net.BlockList(), loop = new net.BlockList(), never = new net.BlockList();
for (const [address, bits] of [["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["169.254.0.0", 16]]) own.addSubnet(address, bits);
for (const [address, bits] of [["fc00::", 7], ["fe80::", 10]]) own.addSubnet(address, bits, "ipv6");
loop.addSubnet("127.0.0.0", 8);
loop.addAddress("::1", "ipv6");
for (const [address, bits] of [["0.0.0.0", 8], ["224.0.0.0", 3]]) never.addSubnet(address, bits);
never.addAddress("::", "ipv6");
never.addSubnet("ff00::", 8, "ipv6");
const within = (list, address) => net.isIP(address) !== 0 && list.check(address, net.isIPv6(address) ? "ipv6" : "ipv4");
export const isLoopback = address => within(loop, address);
export const isPrivate = address => within(own, address) || isLoopback(address);
export const isNobody = address => within(never, address);

function fixedOrigin(raw) {
  const url = parsed(raw), host = url.hostname;
  requireThat(url.protocol === "https:" || host === "127.0.0.1");
  requireThat(!host.startsWith("[") && (!net.isIP(host) || host === "127.0.0.1"));
  requireThat(url.pathname === "/" && !url.search);
  return url.origin;
}

const policies = ["https", "https-or-loopback-http", "https-or-private-network-http"];
/** The origin of an address that the user entered, or null when the policy does not permit it. */
function enteredOrigin(raw, policy, authenticated) {
  let url;
  try { url = parsed(raw.trim()); } catch { return null; }
  const host = bare(url);
  if (!host || isNobody(host)) return null;
  if (url.protocol === "https:") return url.origin;
  const here = host === "localhost" || isLoopback(host);
  if (policy === "https-or-loopback-http") return here && !authenticated ? url.origin : null;
  if (policy === "https-or-private-network-http") return here || isPrivate(host) || /.\.local$/.test(host) ? url.origin : null;
  return null;
}
/** Names and numbers that mean another computer in every network. The user repeats these when approving. */
function needsRepeating(origin) {
  const host = bare(new URL(origin));
  return host === "localhost" || host.endsWith(".local") || net.isIP(host) !== 0;
}

export function validate(p, given = {}) {
  requireThat(p && /^[a-z][a-z0-9-]{0,63}$/.test(checkedText(p.id)));
  const name = checkedText(p.name);
  const capabilities = p.capabilities ?? [];
  requireThat(Array.isArray(capabilities) && capabilities.every(c => ["http-status", "persistent-storage"].includes(c)));
  const settings = p.settings ?? [];
  requireThat(Array.isArray(settings) && settings.length <= 32);
  const keys = new Set();
  const plain = [], secure = [];
  for (const s of settings) {
    requireThat(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(checkedText(s.key)) && !keys.has(s.key));
    keys.add(s.key);
    requireThat(["plain", "secure"].includes(s.type ?? "secure"));
    (s.type === "plain" ? plain : secure).push(s.key);
  }

  let auth = null;
  if (p.auth && p.auth.type !== "none") {
    const {type, secret, header, scheme} = p.auth;
    requireThat(secure.includes(secret));
    if (type === "bearer") auth = {header: "Authorization", prefix: "Bearer ", secret};
    else if (type === "x-api-key") auth = {header: "X-Api-Key", prefix: "", secret};
    else if (type === "header" && !reserved(checkedText(header).toLowerCase())) auth = {header, prefix: "", secret};
    else if (type === "authorization-scheme" && /^[a-zA-Z0-9_-]{1,32}$/.test(checkedText(scheme)))
      auth = {header: "Authorization", prefix: scheme + " ", secret};
    else throw new Refusal("Unsupported authentication");
  }

  requireThat(Array.isArray(p.endpoints) && p.endpoints.length >= 1 && p.endpoints.length <= 16);
  const endpoints = [], entered = new Set(), missing = [];
  for (const e of p.endpoints) {
    if (typeof e === "string") {
      const origin = fixedOrigin(e);
      requireThat(!auth || origin.startsWith("https://"));
      endpoints.push(origin);
      continue;
    }
    requireThat(e && plain.includes(e.setting) && policies.includes(e.policy));
    const value = Object.hasOwn(given, e.setting) ? given[e.setting] : "";
    const origin = typeof value === "string" ? enteredOrigin(value, e.policy, auth !== null) : null;
    if (!origin) { if (!missing.includes(e.setting)) missing.push(e.setting); continue; }
    if (!endpoints.includes(origin)) { endpoints.push(origin); entered.add(origin); }
  }

  const readable = secure.filter(key => key !== auth?.secret);
  const local = [...entered].filter(needsRepeating);
  // An approval is a hash of this object. Whatever a plugin does not use stays undefined, so that
  // JSON leaves it out and plugins approved by earlier versions keep their approval.
  const manifest = {
    id: p.id, name, endpoints, auth, plain, capabilities,
    readableKeys: readable.length ? readable : undefined,
    localEndpoints: local.length ? local : undefined,
    missingSettings: missing.length ? missing : undefined,
  };
  const overage = p.snapshotPolicy?.percent ?? "clamp";
  requireThat(["clamp", "preserve-overage"].includes(overage));
  return {manifest, entered, overage: overage === "preserve-overage", look: lookOf(p.icon, name)};
}

/** Letters, a colour and a shape for the menu. What does not fit is replaced, as it is only decoration. */
function lookOf(icon, name) {
  const given = typeof icon?.monogram === "string" ? icon.monogram.trim() : "";
  const fits = given && [...given].length <= 3 && !/[\p{Cc}\p{Cf}]/u.test(given);
  const color = /^#[0-9a-f]{6}$/i.test(icon?.tint ?? "") ? parseInt(icon.tint.slice(1), 16) : 0x6b7280;
  return {letters: fits ? given : [...name.trim()][0].toUpperCase(), color, svg: safeSvg(icon?.svg)};
}
