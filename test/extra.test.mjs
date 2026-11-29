import { test } from "node:test";
import assert from "node:assert/strict";
import { call, text, stubFetch, J, fresh } from "./helpers.mjs";

const CF = "c".repeat(40);
const ok = (result) => J({ success: true, result });

test("Cloudflare KV/D1/DNS/cron so'rov shakllari", async () => {
  fresh();
  const s = stubFetch(({ method, path }) => {
    if (path.endsWith("/keys")) return J({ success: true, result: [{ name: "a" }], result_info: { cursor: "next" } });
    if (path.includes("/d1/database/d1/query")) return ok([{ results: [{ n: 1 }], meta: { rows_read: 1 } }]);
    if (path.endsWith("/dns_records") && method === "POST") return ok({ id: "r1", type: "A", name: "x.example.com", content: "1.2.3.4", ttl: 1, proxied: true });
    if (path.endsWith("/schedules")) return ok({ schedules: [{ cron: "*/5 * * * *" }] });
    return ok({ id: "n1", title: "T" });
  });
  try {
    let r = await call("cf_kv_put", { token: CF, account_id: "a", namespace_id: "n", key: "k/1", value: "qiymat", expiration_ttl: 120 });
    let q = s.log.at(-1);
    assert.ok(!r.isError, text(r));
    assert.equal(q.method, "PUT");
    assert.equal(q.path, "/client/v4/accounts/a/storage/kv/namespaces/n/values/k%2F1");
    assert.equal(q.search, "?expiration_ttl=120");
    assert.ok(q.body instanceof Uint8Array);
    r = await call("cf_kv_list_keys", { token: CF, account_id: "a", namespace_id: "n", prefix: "p", limit: 5 });
    assert.match(text(r), /"cursor": "next"/);
    r = await call("cf_d1_query", { token: CF, account_id: "a", database_id: "d1", sql: "SELECT ?", params: [1] });
    q = s.log.at(-1);
    assert.deepEqual(q.json, { sql: "SELECT ?", params: [1] });
    assert.match(text(r), /"n": 1/);
    r = await call("cf_d1_query", { token: CF, account_id: "a", database_id: "d1", sql: "DELETE FROM t", confirm: true });
    assert.ok(!r.isError);
    r = await call("cf_dns_create", { token: CF, zone_id: "z", type: "A", name: "x", content: "1.2.3.4", proxied: true });
    assert.deepEqual(s.log.at(-1).json, { type: "A", name: "x", content: "1.2.3.4", ttl: 1, proxied: true });
    r = await call("cf_worker_set_schedules", { token: CF, account_id: "a", name: "w", crons: ["*/5 * * * *"] });
    assert.deepEqual(s.log.at(-1).json, [{ cron: "*/5 * * * *" }]);
    assert.equal(s.log.at(-1).method, "PUT");
    r = await call("cf_dns_update", { token: CF, zone_id: "z", record_id: "r" });
    assert.ok(r.isError && /maydon berilmadi/.test(text(r)));
  } finally { s.restore(); }
});

test("UptimeRobot: form so'rovi, xato va holat xaritasi", async () => {
  fresh();
  const KEY = "u1234567-" + "a".repeat(24);
  const s = stubFetch(({ path, body }) => {
    const f = new URLSearchParams(String(body));
    if (path.endsWith("/getMonitors")) return J({ stat: "ok", monitors: [{ id: 1, friendly_name: "bot", url: "https://b", status: 2, interval: 300, all_time_uptime_ratio: "99.9" }] });
    if (path.endsWith("/newMonitor")) return f.get("friendly_name") === "bad" ? J({ stat: "fail", error: { message: "boom" } }) : J({ stat: "ok", monitor: { id: 5, status: 1 } });
    return J({ stat: "ok" });
  });
  try {
    let r = await call("ur_list_monitors", { token: KEY });
    assert.match(text(r), /"status": "up"/);
    const f = new URLSearchParams(String(s.log[0].body));
    assert.equal(f.get("api_key"), KEY);
    assert.equal(f.get("format"), "json");
    r = await call("ur_create_monitor", { token: KEY, friendly_name: "x", url: "https://x.example" });
    assert.equal(new URLSearchParams(String(s.log.at(-1).body)).get("interval"), "300");
    r = await call("ur_create_monitor", { token: KEY, friendly_name: "bad", url: "https://x.example" });
    assert.ok(r.isError && /boom/.test(text(r)));
    assert.ok((await call("ur_create_monitor", { token: KEY, friendly_name: "x", url: "ftp://x" })).isError);
    r = await call("ur_delete_monitor", { token: KEY, monitor_id: 5, confirm: true });
    assert.equal(new URLSearchParams(String(s.log.at(-1).body)).get("id"), "5");
  } finally { s.restore(); }
});

test("AI: Groq/OpenRouter/Gemini so'rov shakli, Pollinations havolasi, modellar ro'yxati", async () => {
  fresh();
  const s = stubFetch(({ host, path }) => {
    if (host === "api.groq.com" && path.endsWith("/chat/completions")) return J({ model: "m1", choices: [{ message: { content: "javob" }, finish_reason: "stop" }], usage: { total_tokens: 5 } });
    if (host === "openrouter.ai" && path.endsWith("/chat/completions")) return J({ model: "x/y", choices: [{ message: { content: "or" } }] });
    if (host === "openrouter.ai" && path.endsWith("/models")) return J({ data: [{ id: "free/m", pricing: { prompt: "0", completion: "0" } }, { id: "paid/m", pricing: { prompt: "1", completion: "1" } }] });
    if (host === "generativelanguage.googleapis.com" && path.includes(":generateContent")) return J({ candidates: [{ content: { parts: [{ text: "gem" }] }, finishReason: "STOP" }] });
    if (host === "text.pollinations.ai") return new Response("poll javob");
  });
  try {
    const KEY = "gsk_" + "k".repeat(30);
    let r = await call("ai_groq_chat", { token: KEY, prompt: "salom", system: "qisqa", max_tokens: 99999, json_mode: true });
    let q = s.log.at(-1);
    assert.match(text(r), /"text": "javob"/);
    assert.equal(q.headers.authorization, "Bearer " + KEY);
    assert.equal(q.json.max_tokens, 4000);
    assert.deepEqual(q.json.messages.map((m) => m.role), ["system", "user"]);
    assert.deepEqual(q.json.response_format, { type: "json_object" });
    assert.ok((await call("ai_groq_chat", { token: KEY })).isError);
    r = await call("ai_openrouter_chat", { token: "sk-or-v1-" + "z".repeat(20), prompt: "hi" });
    assert.equal(s.log.at(-1).json.model, "openrouter/auto");
    r = await call("ai_gemini_chat", { token: "AIza" + "g".repeat(35), prompt: "hi", system: "s" });
    q = s.log.at(-1);
    assert.equal(q.headers["x-goog-api-key"], "AIza" + "g".repeat(35));
    assert.ok(!q.path.includes("AIza") && !q.search.includes("AIza"), "kalit URL da bo'lmasin");
    assert.ok(q.path.includes("gemini-flash-latest") && q.json.systemInstruction);
    assert.ok((await call("ai_gemini_chat", { token: "AIza" + "g".repeat(35), prompt: "x", model: "../bad" })).isError);
    r = await call("ai_list_models", { provider: "openrouter", free_only: true });
    assert.deepEqual(JSON.parse(text(r)), ["free/m"]);
    r = await call("ai_pollinations_image", { prompt: "mushuk & it", width: 5000, seed: 7 });
    const url = JSON.parse(text(r)).url;
    assert.match(url, /^https:\/\/image\.pollinations\.ai\/prompt\/mushuk%20%26%20it\?/);
    assert.match(url, /width=2048/); assert.match(url, /seed=7/);
    r = await call("ai_pollinations_text", { prompt: "salom" });
    assert.equal(text(r), "poll javob");
  } finally { s.restore(); }
});

test("rd_diagnose: crash-loop va Telegram konfliktini aniqlaydi", async () => {
  fresh();
  const RK = "rnd_" + "r".repeat(30);
  const logs = Array.from({ length: 6 }, (_, i) => ({ message: `Bot started polling ${i}` })).concat([{ message: "TelegramConflictError: terminated by other getUpdates request" }]);
  const s = stubFetch(({ path }) => {
    if (path === "/v1/services/srv-1") return J({ name: "mybot", type: "web_service", suspended: "not_suspended", serviceDetails: { url: "https://mybot.onrender.com", plan: "free" }, branch: "main" });
    if (path === "/v1/services/srv-1/deploys") return J([{ deploy: { status: "live", createdAt: "2026-01-01", commit: { message: "fix bug\nlong" } } }]);
    if (path === "/v1/logs") return J({ logs });
  });
  try {
    const r = await call("rd_diagnose", { token: RK, owner_id: "own-1", service_id: "srv-1" });
    const t = text(r);
    assert.ok(!r.isError, t);
    assert.match(t, /mybot/); assert.match(t, /crash-loop/); assert.match(t, /Telegram konflikti/); assert.match(t, /live/);
  } finally { s.restore(); }
});
