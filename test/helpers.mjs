import handler from "../mcp.mjs";
import { clearGhCache } from "../lib/gh-core.mjs";
import { resetLimits } from "../lib/limits.mjs";
import { resetSandbox } from "../lib/sandbox.mjs";

// har bir test oldidan: kesh va so'rov chegarasi hisobini tozalash
export function fresh() { clearGhCache(); resetLimits(); resetSandbox(); }
let id = 1;
export async function rpc(method, params, url = "http://x/mcp", headers = {}) {
  const r = await handler(new Request(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }) }));
  return r.json();
}
export async function call(name, args, url, headers) {
  return (await rpc("tools/call", { name, arguments: args }, url, headers)).result;
}
export const text = (r) => r.content[0].text;
export const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
export const GH = "ghp_" + "a".repeat(36);
export const TG = "123456789:" + "A".repeat(35);

// fetch ni soxta server bilan almashtirish: route(url, init, body) -> Response | undefined
export function stubFetch(route) {
  const log = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    let body = init.body;
    let json;
    if (typeof body === "string") { try { json = JSON.parse(body); } catch { /* matn */ } }
    const rec = { method: init.method || "GET", host: u.host, path: u.pathname, search: u.search, body, json, headers: init.headers || {} };
    log.push(rec);
    const r = await route(rec);
    return r || J({ message: `stub yo'q: ${rec.method} ${rec.host}${rec.path}` }, 404);
  };
  return { log, restore: () => { globalThis.fetch = real; } };
}
