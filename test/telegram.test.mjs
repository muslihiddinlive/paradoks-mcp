import { test } from "node:test";
import assert from "node:assert/strict";
import { call, text, stubFetch, J, TG, fresh } from "./helpers.mjs";

test("send_file: multipart yuklash, to'g'ri metod va fayl", async () => {
  fresh();
  const s = stubFetch(() => J({ ok: true, result: { message_id: 1 } }));
  try {
    const r = await call("send_file", { token: TG, chat_id: "123", filename: "a.json", content: '{"x":1}', encoding: "utf-8", kind: "document", caption: "salom" });
    assert.ok(!r.isError, text(r));
    const q = s.log[0];
    assert.equal(q.path, `/bot${TG}/sendDocument`);
    assert.ok(q.body instanceof FormData);
    assert.equal(q.body.get("chat_id"), "123");
    assert.equal(q.body.get("caption"), "salom");
    const f = q.body.get("document");
    assert.equal(f.name, "a.json");
    assert.equal(await f.text(), '{"x":1}');
    for (const bad of [{ filename: "../x" }, { kind: "zip" }]) assert.ok((await call("send_file", { token: TG, chat_id: 1, filename: "a.txt", content: "x", encoding: "utf-8", ...bad })).isError);
  } finally { s.restore(); }
});

test("create_sticker_set_upload: _by_<bot> qo'shiladi, attach:// bilan multipart", async () => {
  fresh();
  const s = stubFetch(({ path }) => path.endsWith("/getMe") ? J({ ok: true, result: { username: "MyBot" } }) : J({ ok: true, result: true }));
  try {
    const r = await call("create_sticker_set_upload", {
      token: TG, user_id: 42, name: "cats", title: "Mushuklar",
      stickers: [{ filename: "1.webp", content: "AAEC", format: "static", emoji_list: ["🐱"] }, { filename: "2.webp", content: "AwQF", format: "static", emoji_list: ["😺"] }],
    });
    assert.ok(!r.isError, text(r));
    const q = s.log.find((l) => l.path.endsWith("/createNewStickerSet"));
    assert.equal(q.body.get("name"), "cats_by_MyBot");
    assert.equal(q.body.get("user_id"), "42");
    const st = JSON.parse(q.body.get("stickers"));
    assert.deepEqual(st.map((x) => x.sticker), ["attach://file0", "attach://file1"]);
    assert.equal((await q.body.get("file1").arrayBuffer()).byteLength, 3);
    // allaqachon to'g'ri suffiks bo'lsa takrorlanmaydi
    s.log.length = 0;
    await call("create_sticker_set_upload", { token: TG, user_id: 42, name: "cats_by_mybot", title: "T", stickers: [{ filename: "1.webp", content: "AAEC", format: "static", emoji_list: ["🐱"] }] });
    assert.equal(s.log.find((l) => l.path.endsWith("/createNewStickerSet")).body.get("name"), "cats_by_mybot");
  } finally { s.restore(); }
});

test("download_file: matn yoki base64, token havolada ko'rinmaydi", async () => {
  fresh();
  const s = stubFetch(({ path }) => path.endsWith("/getFile") ? J({ ok: true, result: { file_path: "documents/file_1.txt" } }) : path.startsWith("/file/bot") ? new Response("salom dunyo") : null);
  try {
    let r = await call("download_file", { token: TG, file_id: "F" });
    assert.ok(!r.isError && /salom dunyo/.test(text(r)) && !text(r).includes(TG), text(r));
    s.restore();
    const s2 = stubFetch(({ path }) => path.endsWith("/getFile") ? J({ ok: true, result: { file_path: "photos/p.jpg" } }) : new Response(new Uint8Array([255, 216, 255, 0, 1])));
    r = await call("download_file", { token: TG, file_id: "F" });
    assert.match(text(r), /"base64"/);
    s2.restore();
    const s3 = stubFetch(({ path }) => path.endsWith("/getFile") ? J({ ok: true, result: { file_path: "../etc/passwd" } }) : null);
    r = await call("download_file", { token: TG, file_id: "F" });
    assert.ok(r.isError || /noto'g'ri/.test(text(r)));
    s3.restore();
  } finally { s.restore(); }
});

test("oddiy Telegram tool'lari ishlaydi va confirm Telegramga yuborilmaydi", async () => {
  fresh();
  const s = stubFetch(() => J({ ok: true, result: true }));
  try {
    await call("delete_message", { token: TG, chat_id: 1, message_id: 2, confirm: true });
    assert.equal(s.log[0].path, `/bot${TG}/deleteMessage`);
    assert.deepEqual(s.log[0].json, { chat_id: 1, message_id: 2 });
    s.log.length = 0;
    await call("get_sticker_set", { token: TG, name: "x_by_bot" });
    assert.equal(s.log[0].path, `/bot${TG}/getStickerSet`);
  } finally { s.restore(); }
});
