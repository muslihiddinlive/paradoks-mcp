// Qo'shimcha platforma tool'lari: Cloudflare (KV, D1, R2, DNS, Pages, cron), UptimeRobot, AI (Groq, Gemini, OpenRouter, Pollinations), Render diagnostika.
// Tokenlar har chaqiruvda beriladi, saqlanmaydi va javobdan maskalanadi.
import { MAX_OUT, s, n, o, confirmP, needConfirm } from "./common.mjs";
import { http, pmust } from "./platforms.mjs";
import { trunc } from "./gh-core.mjs";

const CF = "https://api.cloudflare.com/client/v4";
const RD = "https://api.render.com/v1";
const TOKEN_RE = /^[A-Za-z0-9_\-.:]{10,400}$/;
const ep = encodeURIComponent;
const b = (description) => ({ type: "boolean", description });
const arr = (description, items = { type: "string" }) => ({ type: "array", items, description });

export const X_TOOLS = [];
const XRUN = new Map();
export const isExtra = (name) => XRUN.has(name);

// opt: { tokenDesc, ro, confirm, noToken }
export function xdef(name, description, props, required, opt, run) {
  const properties = opt.noToken ? { ...props } : { token: s(opt.tokenDesc), ...props };
  if (opt.confirm) properties.confirm = confirmP;
  X_TOOLS.push({
    name, plat: true, description,
    inputSchema: { type: "object", properties, required: [...(opt.noToken ? [] : ["token"]), ...required] },
    annotations: { readOnlyHint: !!opt.ro, destructiveHint: !opt.ro && !!opt.confirm, openWorldHint: true },
  });
  XRUN.set(name, { run, opt });
}

export async function runExtra(name, args = {}) {
  const h = XRUN.get(name);
  if (!h) throw new Error("Noma'lum tool: " + name);
  const token = args.token;
  if (!h.opt.noToken && (!token || !TOKEN_RE.test(token))) throw new Error("Token noto'g'ri formatda");
  const mask = (x) => (token ? String(x).split(token).join("***") : String(x));
  let res;
  try { res = await h.run(args); } catch (e) { throw new Error(mask(e.message || e)); }
  if (res && res.__content) {   // matn + rasm kabi tayyor MCP content (masalan skrinshot)
    return { content: res.__content.map((c) => (c.type === "text" ? { ...c, text: mask(c.text) } : c)) };
  }
  let out = typeof res === "string" ? res : JSON.stringify(res === undefined ? null : res, null, 1);
  out = mask(out);
  if (out.length > MAX_OUT) out = out.slice(0, MAX_OUT) + "\n...(qirqildi)";
  return { content: [{ type: "text", text: out }] };
}

// ═════════════ Cloudflare ═════════════
const cfT = "Cloudflare API Token (My Profile > API Tokens; kerakli ruxsatlar bilan)";
const CFR = { tokenDesc: cfT, ro: true };
const CFW = { tokenDesc: cfT, ro: false };
const CFD = { tokenDesc: cfT, ro: false, confirm: true };
const acc = s("Cloudflare account ID (cf_list_accounts bilan toping)");
const cfCall = async (a, method, path, body) => pmust(await http(CF, a.token, method, path, body), "Cloudflare");
const ns = (a) => `/accounts/${ep(a.account_id)}/storage/kv/namespaces`;

xdef("cf_kv_list_namespaces", "Workers KV namespace'lar ro'yxati", { account_id: acc }, ["account_id"], CFR, async (a) =>
  (await cfCall(a, "GET", `${ns(a)}?per_page=100`)).result.map((x) => ({ id: x.id, title: x.title })));
xdef("cf_kv_create_namespace", "Yangi Workers KV namespace yaratish", { account_id: acc, title: s("Namespace nomi") }, ["account_id", "title"], CFW, async (a) => {
  const d = (await cfCall(a, "POST", ns(a), { title: a.title })).result;
  return { id: d.id, title: d.title };
});
xdef("cf_kv_list_keys", "KV namespace ichidagi kalitlar (prefix va sahifalash bilan)", {
  account_id: acc, namespace_id: s("Namespace ID"), prefix: s("Prefiks filtri (ixtiyoriy)"), limit: n("1-1000 (default 100)"), cursor: s("Keyingi sahifa kursori"),
}, ["account_id", "namespace_id"], CFR, async (a) => {
  const q = [`limit=${Math.min(Math.max(a.limit || 100, 1), 1000)}`, a.prefix && `prefix=${ep(a.prefix)}`, a.cursor && `cursor=${ep(a.cursor)}`].filter(Boolean).join("&");
  const d = await cfCall(a, "GET", `${ns(a)}/${ep(a.namespace_id)}/keys?${q}`);
  return { keys: d.result.map((k) => ({ name: k.name, expiration: k.expiration })), cursor: d.result_info?.cursor || null };
});
xdef("cf_kv_get", "KV'dan qiymat o'qish", { account_id: acc, namespace_id: s("Namespace ID"), key: s("Kalit") }, ["account_id", "namespace_id", "key"], CFR, async (a) => {
  const r = await http(CF, a.token, "GET", `${ns(a)}/${ep(a.namespace_id)}/values/${ep(a.key)}`);
  if (!r.ok) pmust(r, "Cloudflare");
  return typeof r.data === "string" ? r.data : JSON.stringify(r.data);
});
xdef("cf_kv_put", "KV'ga qiymat yozish (kalit bor bo'lsa almashtiradi)", {
  account_id: acc, namespace_id: s("Namespace ID"), key: s("Kalit"), value: s("Qiymat (matn)"), expiration_ttl: n("Necha soniyadan keyin o'chsin (ixtiyoriy, kamida 60)"),
}, ["account_id", "namespace_id", "key", "value"], CFW, async (a) => {
  const q = a.expiration_ttl ? `?expiration_ttl=${parseInt(a.expiration_ttl)}` : "";
  pmust(await http(CF, a.token, "PUT", `${ns(a)}/${ep(a.namespace_id)}/values/${ep(a.key)}${q}`, new TextEncoder().encode(String(a.value))), "Cloudflare");
  return { stored: a.key, bytes: new TextEncoder().encode(String(a.value)).length };
});
xdef("cf_kv_delete", "KV'dan kalitni o'chirish (tasdiq kerak)", { account_id: acc, namespace_id: s("Namespace ID"), key: s("Kalit") }, ["account_id", "namespace_id", "key"], CFD, async (a) => {
  needConfirm(a, `KV kaliti "${a.key}" o'chiriladi`);
  await cfCall(a, "DELETE", `${ns(a)}/${ep(a.namespace_id)}/values/${ep(a.key)}`);
  return { deleted: a.key };
});

// D1
const d1 = (a) => `/accounts/${ep(a.account_id)}/d1/database`;
xdef("cf_d1_list", "D1 ma'lumotlar bazalari ro'yxati", { account_id: acc }, ["account_id"], CFR, async (a) =>
  (await cfCall(a, "GET", `${d1(a)}?per_page=100`)).result.map((x) => ({ id: x.uuid, name: x.name, created: x.created_at, size: x.file_size })));
xdef("cf_d1_create", "Yangi D1 bazasi yaratish", { account_id: acc, name: s("Baza nomi") }, ["account_id", "name"], CFW, async (a) => {
  const d = (await cfCall(a, "POST", d1(a), { name: a.name })).result;
  return { id: d.uuid, name: d.name };
});
const D1_RISKY = /\b(DROP|DELETE|TRUNCATE|ALTER|UPDATE)\b/i;
xdef("cf_d1_query", "D1 bazasiga SQL so'rovi (SQLite). SELECT/INSERT/CREATE erkin; DROP/DELETE/UPDATE/ALTER/TRUNCATE tasdiq (confirm) talab qiladi. ? o'rniga params ishlating", {
  account_id: acc, database_id: s("D1 baza ID (cf_d1_list dan)"), sql: s("SQL so'rovi"), params: arr("? belgilar uchun qiymatlar", {}),
}, ["account_id", "database_id", "sql"], { tokenDesc: cfT, ro: false, confirm: true }, async (a) => {
  const sql = String(a.sql || "");
  if (!sql.trim()) throw new Error("sql bo'sh");
  if (D1_RISKY.test(sql)) needConfirm(a, "SQL ma'lumot yoki sxemani o'zgartiradi/o'chiradi");
  const d = await cfCall(a, "POST", `${d1(a)}/${ep(a.database_id)}/query`, { sql, params: Array.isArray(a.params) ? a.params : [] });
  const r = d.result || [];
  return r.length === 1 ? { rows: r[0].results, meta: r[0].meta } : r.map((x) => ({ rows: x.results, meta: x.meta }));
});

// R2 (faqat bucket'lar; obyektlar S3 API orqali)
xdef("cf_r2_list_buckets", "R2 bucket'lar ro'yxati", { account_id: acc }, ["account_id"], CFR, async (a) =>
  ((await cfCall(a, "GET", `/accounts/${ep(a.account_id)}/r2/buckets`)).result?.buckets || []).map((x) => ({ name: x.name, created: x.creation_date, location: x.location })));
xdef("cf_r2_create_bucket", "Yangi R2 bucket yaratish", { account_id: acc, name: s("Bucket nomi (kichik harf, raqam, -)"), location_hint: s("wnam, enam, weur, eeur, apac (ixtiyoriy)") }, ["account_id", "name"], CFW, async (a) => {
  const d = (await cfCall(a, "POST", `/accounts/${ep(a.account_id)}/r2/buckets`, a.location_hint ? { name: a.name, locationHint: a.location_hint } : { name: a.name })).result;
  return { name: d.name, created: d.creation_date };
});

// DNS
xdef("cf_list_zones", "Domen zonalari (zone ID olish uchun)", { name: s("Domen bo'yicha filtr (ixtiyoriy)") }, [], CFR, async (a) =>
  (await cfCall(a, "GET", `/zones?per_page=50${a.name ? "&name=" + ep(a.name) : ""}`)).result.map((z) => ({ id: z.id, name: z.name, status: z.status, plan: z.plan?.name })));
const dnsRow = (x) => ({ id: x.id, type: x.type, name: x.name, content: x.content, ttl: x.ttl, proxied: x.proxied, priority: x.priority });
xdef("cf_dns_list", "Zonadagi DNS yozuvlari", { zone_id: s("Zone ID"), type: s("A, AAAA, CNAME, TXT, MX ... (ixtiyoriy)"), name: s("To'liq nom filtri (ixtiyoriy)") }, ["zone_id"], CFR, async (a) => {
  const q = ["per_page=100", a.type && `type=${ep(a.type)}`, a.name && `name=${ep(a.name)}`].filter(Boolean).join("&");
  return (await cfCall(a, "GET", `/zones/${ep(a.zone_id)}/dns_records?${q}`)).result.map(dnsRow);
});
xdef("cf_dns_create", "DNS yozuvi yaratish", {
  zone_id: s("Zone ID"), type: s("A, AAAA, CNAME, TXT, MX ..."), name: s("Nom (masalan app yoki app.example.com)"), content: s("Qiymat (IP, manzil, matn)"),
  ttl: n("Soniya (1 = avtomatik)"), proxied: b("Cloudflare proksi orqali (faqat A/AAAA/CNAME)"), priority: n("MX uchun ustuvorlik"),
}, ["zone_id", "type", "name", "content"], CFW, async (a) => {
  const body = { type: a.type, name: a.name, content: a.content, ttl: a.ttl || 1 };
  if (a.proxied !== undefined) body.proxied = a.proxied;
  if (a.priority !== undefined) body.priority = a.priority;
  return dnsRow((await cfCall(a, "POST", `/zones/${ep(a.zone_id)}/dns_records`, body)).result);
});
xdef("cf_dns_update", "DNS yozuvini qisman yangilash (faqat berilgan maydonlar o'zgaradi)", {
  zone_id: s("Zone ID"), record_id: s("Yozuv ID (cf_dns_list dan)"), type: s("Tur"), name: s("Nom"), content: s("Qiymat"), ttl: n("TTL"), proxied: b("Proksi"),
}, ["zone_id", "record_id"], CFW, async (a) => {
  const body = {};
  for (const k of ["type", "name", "content", "ttl", "proxied"]) if (a[k] !== undefined) body[k] = a[k];
  if (!Object.keys(body).length) throw new Error("O'zgartiriladigan maydon berilmadi");
  return dnsRow((await cfCall(a, "PATCH", `/zones/${ep(a.zone_id)}/dns_records/${ep(a.record_id)}`, body)).result);
});
xdef("cf_dns_delete", "DNS yozuvini o'chirish (tasdiq kerak)", { zone_id: s("Zone ID"), record_id: s("Yozuv ID") }, ["zone_id", "record_id"], CFD, async (a) => {
  needConfirm(a, `DNS yozuvi ${a.record_id} o'chiriladi`);
  await cfCall(a, "DELETE", `/zones/${ep(a.zone_id)}/dns_records/${ep(a.record_id)}`);
  return { deleted: a.record_id };
});

// Pages va cron
xdef("cf_pages_list_projects", "Cloudflare Pages loyihalari", { account_id: acc }, ["account_id"], CFR, async (a) =>
  (await cfCall(a, "GET", `/accounts/${ep(a.account_id)}/pages/projects`)).result.map((p) => ({ name: p.name, subdomain: p.subdomain, domains: p.domains, production_branch: p.production_branch, source: p.source?.config ? `${p.source.config.owner}/${p.source.config.repo_name}` : null, created: p.created_on })));
xdef("cf_pages_list_deployments", "Pages loyihasining deploy'lari (holat, muhit, commit)", { account_id: acc, project_name: s("Pages loyiha nomi") }, ["account_id", "project_name"], CFR, async (a) =>
  (await cfCall(a, "GET", `/accounts/${ep(a.account_id)}/pages/projects/${ep(a.project_name)}/deployments?per_page=10`)).result.map((d) => ({ id: d.id, env: d.environment, status: d.latest_stage?.name + ":" + d.latest_stage?.status, url: d.url, created: d.created_on, commit: d.deployment_trigger?.metadata?.commit_message?.split("\n")[0] })));
xdef("cf_worker_get_schedules", "Worker'ning cron jadvallari", { account_id: acc, name: s("Worker nomi") }, ["account_id", "name"], CFR, async (a) =>
  (await cfCall(a, "GET", `/accounts/${ep(a.account_id)}/workers/scripts/${ep(a.name)}/schedules`)).result?.schedules || []);
xdef("cf_worker_set_schedules", "Worker'ning cron jadvallarini TO'LIQ almashtirish (masalan har 5 daqiqada Render botni uyg'otish). Bo'sh ro'yxat hamma cron'ni o'chiradi: tasdiq kerak", {
  account_id: acc, name: s("Worker nomi"), crons: arr("Cron ifodalari, masalan [\"*/5 * * * *\"]"),
}, ["account_id", "name", "crons"], CFD, async (a) => {
  const crons = Array.isArray(a.crons) ? a.crons : [];
  if (!crons.length) needConfirm(a, "Worker'ning hamma cron jadvallari o'chiriladi");
  const d = await cfCall(a, "PUT", `/accounts/${ep(a.account_id)}/workers/scripts/${ep(a.name)}/schedules`, crons.map((cron) => ({ cron: String(cron) })));
  return d.result?.schedules || [];
});

// ═════════════ UptimeRobot ═════════════
const urT = "UptimeRobot API key (My Settings > API Settings: Main yoki Monitor-specific read/write key)";
async function ur(token, method, params = {}) {
  const res = await fetch(`https://api.uptimerobot.com/v2/${method}`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "cache-control": "no-cache" },
    body: new URLSearchParams({ api_key: token, format: "json", ...params }),
  });
  let d;
  try { d = await res.json(); } catch { throw new Error(`UptimeRobot ${res.status}: javob JSON emas`); }
  if (d.stat !== "ok") throw new Error("UptimeRobot: " + (d.error?.message || d.error?.type || JSON.stringify(d).slice(0, 200)));
  return d;
}
const URSTATUS = { 0: "paused", 1: "not checked yet", 2: "up", 8: "seems down", 9: "down" };
xdef("ur_account", "UptimeRobot akkaunt ma'lumoti (limitlar, monitorlar soni)", {}, [], { tokenDesc: urT, ro: true }, async (a) => {
  const d = (await ur(a.token, "getAccountDetails")).account;
  return { email: d.email, monitor_limit: d.monitor_limit, monitor_interval: d.monitor_interval, up: d.up_monitors, down: d.down_monitors, paused: d.paused_monitors };
});
xdef("ur_list_monitors", "UptimeRobot monitorlari (holat, interval, uptime foizi)", { search: s("Nom yoki URL bo'yicha qidiruv (ixtiyoriy)") }, [], { tokenDesc: urT, ro: true }, async (a) => {
  const d = await ur(a.token, "getMonitors", { all_time_uptime_ratio: "1", limit: "50", ...(a.search ? { search: a.search } : {}) });
  return d.monitors.map((m) => ({ id: m.id, name: m.friendly_name, url: m.url, status: URSTATUS[m.status] || m.status, interval: m.interval, uptime: m.all_time_uptime_ratio ? m.all_time_uptime_ratio + "%" : undefined }));
});
xdef("ur_create_monitor", "Yangi HTTP(s) monitor yaratish (masalan Render botni uxlatmaslik uchun har 5 daqiqada ping)", {
  friendly_name: s("Monitor nomi"), url: s("Tekshiriladigan URL (https://...)"), type: n("1 = HTTP(s) (default), 2 = keyword, 3 = ping"), interval: n("Soniya (bepul rejada kamida 300)"),
}, ["friendly_name", "url"], { tokenDesc: urT, ro: false }, async (a) => {
  if (!/^https?:\/\//i.test(String(a.url))) throw new Error("url http:// yoki https:// bilan boshlansin");
  const d = await ur(a.token, "newMonitor", { friendly_name: a.friendly_name, url: a.url, type: String(a.type || 1), interval: String(a.interval || 300) });
  return { id: d.monitor.id, status: d.monitor.status };
});
xdef("ur_pause_monitor", "Monitorni to'xtatib turish", { monitor_id: n("Monitor ID") }, ["monitor_id"], { tokenDesc: urT, ro: false }, async (a) => {
  await ur(a.token, "editMonitor", { id: String(a.monitor_id), status: "0" });
  return { paused: a.monitor_id };
});
xdef("ur_resume_monitor", "To'xtatilgan monitorni qayta yoqish", { monitor_id: n("Monitor ID") }, ["monitor_id"], { tokenDesc: urT, ro: false }, async (a) => {
  await ur(a.token, "editMonitor", { id: String(a.monitor_id), status: "1" });
  return { resumed: a.monitor_id };
});
xdef("ur_delete_monitor", "Monitorni o'chirish (tasdiq kerak)", { monitor_id: n("Monitor ID") }, ["monitor_id"], { tokenDesc: urT, ro: false, confirm: true }, async (a) => {
  needConfirm(a, `monitor ${a.monitor_id} o'chiriladi`);
  await ur(a.token, "deleteMonitor", { id: String(a.monitor_id) });
  return { deleted: a.monitor_id };
});

// ═════════════ AI ═════════════
const msgs = (a) => {
  if (Array.isArray(a.messages) && a.messages.length) return a.messages;
  if (!a.prompt) throw new Error("prompt yoki messages bering");
  return [...(a.system ? [{ role: "system", content: String(a.system) }] : []), { role: "user", content: String(a.prompt) }];
};
const maxTok = (a) => Math.min(Math.max(parseInt(a.max_tokens) || 800, 16), 4000);
const chatProps = {
  prompt: s("Savol/topshiriq matni"), system: s("Tizim ko'rsatmasi (ixtiyoriy)"), messages: arr("To'liq suhbat [{role,content}] (prompt o'rniga)", { type: "object" }),
  model: s("Model nomi (ai_list_models bilan ko'ring)"), temperature: { type: "number", description: "0-2 (default 0.7)" }, max_tokens: n("Javob uzunligi (default 800, eng ko'pi 4000)"),
};
async function openaiChat(url, token, a, model, extraHeaders = {}) {
  const body = { model, messages: msgs(a), temperature: a.temperature ?? 0.7, max_tokens: maxTok(a) };
  if (a.json_mode) body.response_format = { type: "json_object" };
  const res = await fetch(url, { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json", ...extraHeaders }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status}: ${d.error?.message || JSON.stringify(d).slice(0, 300)}`);
  return { model: d.model || model, text: d.choices?.[0]?.message?.content ?? "", finish: d.choices?.[0]?.finish_reason, usage: d.usage };
}
xdef("ai_groq_chat", "Groq orqali tez AI so'rovi (bepul kalit: console.groq.com). Modelni ai_list_models(provider='groq') bilan tanlang", { ...chatProps, json_mode: b("Faqat JSON qaytarsin") }, [], { tokenDesc: "Groq API key (gsk_...)", ro: false }, async (a) =>
  openaiChat("https://api.groq.com/openai/v1/chat/completions", a.token, a, a.model || "llama-3.3-70b-versatile"));
xdef("ai_openrouter_chat", "OpenRouter orqali istalgan modelga so'rov (bepul modellar ham bor: ai_list_models(provider='openrouter', free_only=true))", { ...chatProps, json_mode: b("Faqat JSON qaytarsin") }, [], { tokenDesc: "OpenRouter API key (sk-or-...)", ro: false }, async (a) =>
  openaiChat("https://openrouter.ai/api/v1/chat/completions", a.token, a, a.model || "openrouter/auto", { "x-title": "paradoks-mcp" }));
xdef("ai_gemini_chat", "Google Gemini orqali AI so'rovi (bepul kalit: aistudio.google.com)", {
  prompt: chatProps.prompt, system: chatProps.system, model: s("Model (default gemini-flash-latest; ai_list_models bilan ko'ring)"), temperature: chatProps.temperature, max_tokens: chatProps.max_tokens,
}, ["prompt"], { tokenDesc: "Google AI Studio API key (AIza...)", ro: false }, async (a) => {
  const model = String(a.model || "gemini-flash-latest");
  if (!/^[A-Za-z0-9_.\-]{2,80}$/.test(model)) throw new Error("model noto'g'ri");
  const body = { contents: [{ role: "user", parts: [{ text: String(a.prompt) }] }], generationConfig: { temperature: a.temperature ?? 0.7, maxOutputTokens: maxTok(a) } };
  if (a.system) body.systemInstruction = { parts: [{ text: String(a.system) }] };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "x-goog-api-key": a.token, "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status}: ${d.error?.message || JSON.stringify(d).slice(0, 300)}`);
  const c = d.candidates?.[0];
  return { model, text: (c?.content?.parts || []).map((p) => p.text || "").join(""), finish: c?.finishReason, usage: d.usageMetadata };
});
xdef("ai_list_models", "AI provayderdagi mavjud modellar ro'yxati (groq, openrouter yoki gemini)", {
  provider: s("groq, openrouter yoki gemini"), token: s("API key (openrouter uchun shart emas)"), free_only: b("Faqat bepul modellar (openrouter uchun)"),
}, ["provider"], { noToken: true, ro: true }, async (a) => {
  const p = String(a.provider || "");
  const key = a.token ? String(a.token) : "";
  if (key && !TOKEN_RE.test(key)) throw new Error("Token noto'g'ri formatda");
  let res;
  if (p === "groq") { if (!key) throw new Error("groq uchun token kerak"); res = await fetch("https://api.groq.com/openai/v1/models", { headers: { authorization: "Bearer " + key } }); }
  else if (p === "openrouter") res = await fetch("https://openrouter.ai/api/v1/models");
  else if (p === "gemini") { if (!key) throw new Error("gemini uchun token kerak"); res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", { headers: { "x-goog-api-key": key } }); }
  else throw new Error("provider: groq, openrouter yoki gemini");
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status}: ${(d.error?.message || JSON.stringify(d)).replace(key || "\u0000", "***").slice(0, 300)}`);
  if (p === "gemini") return (d.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace(/^models\//, ""));
  let list = d.data || [];
  if (p === "openrouter" && a.free_only) list = list.filter((m) => Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0);
  return list.slice(0, 150).map((m) => m.id);
});
xdef("ai_pollinations_image", "Pollinations orqali KALITSIZ rasm yaratish: tayyor rasm havolasini qaytaradi (havola ochilganda rasm generatsiya bo'ladi)", {
  prompt: s("Rasm tavsifi (ingliz tilida yaxshiroq)"), width: n("Eni (default 1024)"), height: n("Bo'yi (default 1024)"), seed: n("Takrorlanuvchanlik uchun seed (ixtiyoriy)"), model: s("Model nomi (ixtiyoriy, masalan flux)"), enhance: b("Tavsifni avtomatik yaxshilash"),
}, ["prompt"], { noToken: true, ro: true }, async (a) => {
  const q = new URLSearchParams({ width: String(Math.min(a.width || 1024, 2048)), height: String(Math.min(a.height || 1024, 2048)), nologo: "true" });
  if (a.seed !== undefined) q.set("seed", String(parseInt(a.seed)));
  if (a.model) q.set("model", String(a.model));
  if (a.enhance) q.set("enhance", "true");
  const url = `https://image.pollinations.ai/prompt/${ep(String(a.prompt).slice(0, 1500))}?${q}`;
  return { url, markdown: `![rasm](${url})` };
});
xdef("ai_pollinations_text", "Pollinations orqali KALITSIZ matn generatsiyasi", { prompt: s("Savol"), system: s("Tizim ko'rsatmasi (ixtiyoriy)"), model: s("Model (ixtiyoriy)"), seed: n("Seed (ixtiyoriy)") }, ["prompt"], { noToken: true, ro: true }, async (a) => {
  const q = new URLSearchParams();
  if (a.system) q.set("system", String(a.system).slice(0, 1000));
  if (a.model) q.set("model", String(a.model));
  if (a.seed !== undefined) q.set("seed", String(parseInt(a.seed)));
  const res = await fetch(`https://text.pollinations.ai/${ep(String(a.prompt).slice(0, 3000))}${q.toString() ? "?" + q : ""}`, { signal: AbortSignal.timeout(25000) });
  const t = await res.text();
  if (!res.ok) throw new Error(`Pollinations ${res.status}: ${trunc(t, 200)}`);
  return t;
});

// ═════════════ Render diagnostika ═════════════
const CRASH_HINTS = [
  [/EADDRINUSE/, "Port band (EADDRINUSE): ikkita jarayon bir portda"],
  [/No open ports detected|Port scan timeout/i, "Render ochiq port topmadi: web servis $PORT da tinglashi kerak (yoki servis turi Background Worker bo'lsin)"],
  [/Cannot find module|ModuleNotFoundError|No module named/, "Kutubxona topilmadi: requirements/package.json va build buyrug'ini tekshiring"],
  [/can't use getUpdates method while webhook is active|terminated by other getUpdates|TelegramConflictError/i, "Telegram konflikti: bir vaqtda webhook va polling (yoki ikkita nusxa) ishlayapti; faqat bittasi bo'lsin"],
  [/out of memory|OOM|SIGKILL|Killed/i, "Xotira yetishmayapti (OOM/SIGKILL): bepul rejada 512 MB"],
  [/Traceback \(most recent call last\)|UnhandledPromiseRejection|Unhandled exception|Fatal error/i, "Ishlov berilmagan xato (crash): logdagi stack trace'ga qarang"],
];
xdef("rd_diagnose", "Render servisini BITTA chaqiruvda tashxis qilish: holat, oxirgi deploy'lar, log oxiri va crash-loop (qayta-qayta ishga tushish) belgilari + ehtimoliy sabab", {
  owner_id: s("Owner ID (rd_whoami / rd_list_services dan)"), service_id: s("Render service ID (srv-...)"), log_lines: n("Nechta log satri (default 60, eng ko'pi 100)"),
}, ["owner_id", "service_id"], { tokenDesc: "Render API key (Account Settings > API Keys)", ro: true }, async (a) => {
  const lim = Math.min(Math.max(a.log_lines || 60, 10), 100);
  const id = ep(a.service_id);
  const [svc, deps, logs] = await Promise.allSettled([
    http(RD, a.token, "GET", `/services/${id}`),
    http(RD, a.token, "GET", `/services/${id}/deploys?limit=3`),
    http(RD, a.token, "GET", `/logs?ownerId=${ep(a.owner_id)}&resource=${id}&limit=${lim}`),
  ]);
  const ok = (x) => (x.status === "fulfilled" && x.value.ok ? x.value.data : null);
  const out = [];
  const sv = ok(svc);
  if (sv) out.push(`# ${sv.name} (${sv.type}) | ${sv.suspended === "suspended" ? "TO'XTATILGAN" : "faol"} | ${sv.serviceDetails?.url || ""}`, `repo: ${sv.repo || "-"} | branch: ${sv.branch || "-"} | reja: ${sv.serviceDetails?.plan || "-"} | autoDeploy: ${sv.autoDeploy}`);
  else out.push("(servis ma'lumoti olinmadi: token/ID ni tekshiring)");
  const dl = (Array.isArray(ok(deps)) ? ok(deps) : []).map((x) => x.deploy || x);
  if (dl.length) out.push("", "## Oxirgi deploy'lar", ...dl.map((d) => `- ${d.status} | ${d.createdAt} | ${trunc((d.commit?.message || "").split("\n")[0], 80)}`));
  const lg = ((ok(logs) || {}).logs || []).map((l) => String(l.message || "").replace(/\x1b\[[0-9;]*m/g, ""));
  if (lg.length) {
    const starts = lg.filter((l) => /Listening|Starting|Started|Booting|Your service is live|Application startup complete|Bot started|polling/i.test(l)).length;
    const hints = CRASH_HINTS.filter(([re]) => lg.some((l) => re.test(l))).map(([, h]) => h);
    if (starts >= 3) hints.unshift(`Log'da ${starts} marta "ishga tushdi" yozuvi: servis qayta-qayta ishga tushayapti (crash-loop ehtimoli)`);
    out.push("", hints.length ? "## Ehtimoliy sabablar" : "## Tashxis", ...(hints.length ? hints.map((h) => "- " + h) : ["Aniq xato belgisi topilmadi"]));
    out.push("", `## Log oxiri (${lg.length} satr)`, ...lg.slice(-40).map((l) => trunc(l, 250)));
  } else out.push("", "(log olinmadi yoki bo'sh)");
  return out.join("\n");
});
