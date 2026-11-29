import { test } from "node:test";
import assert from "node:assert/strict";
import { rpc, call, text, stubFetch, J, TG, fresh } from "./helpers.mjs";

const tools = (await rpc("tools/list")).result.tools;
const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

test("tool ro'yxati: dublikat yo'q, schema to'g'ri, annotatsiya hammasida bor", () => {
  assert.ok(tools.length >= 200, "kamida 200 tool");
  assert.equal(new Set(tools.map((t) => t.name)).size, tools.length);
  for (const t of tools) {
    assert.ok(t.description && t.description.length > 5, `${t.name}: tavsif yo'q`);
    for (const r of t.inputSchema.required) assert.ok(r in t.inputSchema.properties, `${t.name}: required '${r}' properties da yo'q`);
    assert.ok(t.annotations && typeof t.annotations.readOnlyHint === "boolean", `${t.name}: annotations yo'q`);
    assert.ok(!("run" in t) && !("gh" in t) && !("plat" in t) && !("method" in t), `${t.name}: ichki maydon sizib chiqdi`);
  }
});

test("confirm parametri bor tool'lar destructive yoki readOnly emas deb belgilangan", () => {
  for (const t of tools) if (t.inputSchema.properties.confirm) assert.equal(t.annotations.readOnlyHint, false, `${t.name} readOnly bo'lmasligi kerak`);
});

test("eski tool nomlari saqlangan", () => {
  for (const n of ["send_message", "call_api", "gh_whoami", "gh_push_files", "cf_deploy_worker", "nl_deploy_files", "rd_logs", "sh_api"]) assert.ok(byName[n], n);
});

test("xavfli amallar tasdiqsiz bitta tarmoq so'rovi ham yubormaydi", async () => {
  fresh();
  const s = stubFetch(() => J({ ok: true, result: [] }));
  try {
    const cases = [
      ["delete_message", { token: TG, chat_id: 1, message_id: 2 }],
      ["ban_chat_member", { token: TG, chat_id: 1, user_id: 2 }],
      ["delete_webhook", { token: TG }],
      ["delete_sticker_set", { token: TG, name: "x_by_bot" }],
      ["delete_sticker_from_set", { token: TG, sticker: "f" }],
      ["call_api", { token: TG, method: "leaveChat", params: { chat_id: 1 } }],
      ["call_api", { token: TG, method: "deleteMessages", params: { chat_id: 1 } }],
      ["cf_kv_delete", { token: "c".repeat(40), account_id: "a", namespace_id: "n", key: "k" }],
      ["cf_dns_delete", { token: "c".repeat(40), zone_id: "z", record_id: "r" }],
      ["cf_d1_query", { token: "c".repeat(40), account_id: "a", database_id: "d", sql: "DELETE FROM t" }],
      ["cf_d1_query", { token: "c".repeat(40), account_id: "a", database_id: "d", sql: "drop table t" }],
      ["cf_worker_set_schedules", { token: "c".repeat(40), account_id: "a", name: "w", crons: [] }],
      ["ur_delete_monitor", { token: "u1234567-" + "a".repeat(24), monitor_id: 1 }],
    ];
    for (const [name, args] of cases) {
      s.log.length = 0;
      const r = await call(name, args);
      assert.ok(r.isError && /TASDIQ/.test(text(r)), `${name} ${JSON.stringify(args).slice(0, 60)} bloklanmadi: ${text(r).slice(0, 80)}`);
      assert.equal(s.log.length, 0, `${name}: so'rov yuborildi`);
    }
  } finally { s.restore(); }
});

test("xavfsiz amallar tasdiqsiz ishlaydi (Telegram unban, D1 SELECT/INSERT)", async () => {
  fresh();
  const s = stubFetch(({ host }) => host.includes("telegram") ? J({ ok: true, result: true }) : J({ success: true, result: [{ results: [], meta: {} }] }));
  try {
    let r = await call("unban_chat_member", { token: TG, chat_id: 1, user_id: 2 });
    assert.ok(!r.isError, text(r));
    r = await call("cf_d1_query", { token: "c".repeat(40), account_id: "a", database_id: "d", sql: "INSERT INTO t(a) VALUES(?)", params: [1] });
    assert.ok(!r.isError, text(r));
  } finally { s.restore(); }
});

test("token javobdan maskalanadi (Telegram, Cloudflare, AI)", async () => {
  fresh();
  const key = "gsk_" + "b".repeat(40);
  const s = stubFetch(({ host }) => host.includes("telegram") ? J({ ok: false, description: `bad ${TG}` }, 400) : host.includes("groq") ? J({ error: { message: `kalit ${key} noto'g'ri` } }, 401) : J({ success: false, errors: [{ message: "x " + "c".repeat(40) }] }, 403));
  try {
    let r = await call("get_me", { token: TG });
    assert.ok(!text(r).includes(TG) && text(r).includes("***"));
    r = await call("ai_groq_chat", { token: key, prompt: "salom" });
    assert.ok(r.isError && !text(r).includes(key));
    r = await call("cf_list_accounts", { token: "c".repeat(40) });
    assert.ok(!text(r).includes("c".repeat(40)));
  } finally { s.restore(); }
});
