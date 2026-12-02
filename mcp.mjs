// Paradoks MCP: Telegram + GitHub + Cloudflare + Netlify + Render + YouTube + Google Drive + Google Sheets (Streamable HTTP, stateless).
// Tokenlar har tool chaqiruvida beriladi va HECH QACHON saqlanmaydi yoki log qilinmaydi.

import { GH_TOOLS, runGithub } from "./lib/github.mjs";
import { TOOLS, runTelegram } from "./lib/telegram.mjs";
import { P_TOOLS, runPlatform } from "./lib/platforms.mjs";
import { X_TOOLS, isExtra, runExtra } from "./lib/extra.mjs";
import "./lib/sandbox.mjs";
import { checkLimit } from "./lib/limits.mjs";
import { PAGE } from "./lib/page.mjs";

// Annotatsiyalar (readOnlyHint/destructiveHint): tool'da bo'lmasa, nomi va confirm parametridan aniqlanadi
const READ_RE = /^(get|list|search|whoami|verify|info|read|latest|download)|_(get|list|search|whoami|verify|info|read|logs|latest|diagnose)(_|$)/;
function annotate(t) {
  if (t.annotations) return t;
  const props = t.inputSchema?.properties || {};
  const destructive = !!props.confirm;
  const ro = !destructive && !props.method && READ_RE.test(t.name);
  return { ...t, annotations: { readOnlyHint: ro, destructiveHint: !ro && destructive, openWorldHint: true } };
}

const PUBLIC_TOOLS = [...TOOLS, ...GH_TOOLS, ...P_TOOLS, ...X_TOOLS].map(({ method, gh, plat, ...rest }) => annotate(rest));

async function runTool(name, args = {}) {
  if (isExtra(name)) return runExtra(name, args);
  if (typeof name === "string" && name.startsWith("gh_")) return runGithub(name, args);
  if (typeof name === "string" && /^(cf|nl|rd|yt|drv|sh)_/.test(name)) return runPlatform(name, args);
  return runTelegram(name, args);
}

async function handleRpc(msg, ctx) {
  const { id, method, params } = msg;
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (id === undefined) return null; // notification

  try {
    switch (method) {
      case "initialize":
        return ok({
          protocolVersion: params?.protocolVersion || "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: "paradoks-mcp", version: "1.2.0" },
        });
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: PUBLIC_TOOLS });
      case "tools/call":
        try {
          const lim = await checkLimit({ request: ctx.request, url: ctx.url, name: params?.name, args: params?.arguments });
          if (!lim.ok) return ok({ content: [{ type: "text", text: lim.message }], isError: true });
          return ok(await runTool(params?.name, params?.arguments));
        } catch (e) {
          // xato matnida token bo'lsa ham chiqib ketmasin (hamma platformalar uchun)
          let text = String(e.message);
          for (const k of ["token", "api_key", "key", "secret", "value"]) {
            const v = params?.arguments?.[k];
            if (typeof v === "string" && v.length >= 6) text = text.split(v).join("***");
          }
          return ok({ content: [{ type: "text", text }], isError: true });
        }
      default:
        return err(-32601, "Method not found: " + method);
    }
  } catch (e) {
    return err(-32603, "Internal error");
  }
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, mcp-session-id, mcp-protocol-version, authorization",
};

export default async (request) => {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  if (url.pathname === "/mcp") {
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: CORS });
    let payload;
    try { payload = await request.json(); }
    catch { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers: CORS }); }

    const batch = Array.isArray(payload);
    const results = (await Promise.all((batch ? payload : [payload]).map((m) => handleRpc(m, { request, url })))).filter(Boolean);
    if (!results.length) return new Response(null, { status: 202, headers: CORS });
    return Response.json(batch ? results : results[0], { headers: CORS });
  }

  return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
};

export const config = { path: ["/", "/mcp"] };
