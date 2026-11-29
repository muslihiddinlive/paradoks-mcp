import { MAX_OUT, s, n, o, confirmP, needConfirm } from "./common.mjs";
import { b64bytes, tryText, bytesB64 } from "./gh-core.mjs";

const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,}$/;

const chat = s("Chat ID yoki @username");

function tool(name, description, method, props = {}, required = []) {
  return {
    name,
    method,
    description,
    inputSchema: {
      type: "object",
      properties: { token: s("Bot token (BotFather'dan)"), ...props },
      required: ["token", ...required],
    },
  };
}

export const TOOLS = [
  tool("get_me", "Bot haqida ma'lumot (token tekshirish uchun ham)", "getMe"),
  tool("send_message", "Matnli xabar yuborish", "sendMessage", {
    chat_id: chat, text: s("Xabar matni"), parse_mode: s("HTML yoki MarkdownV2"),
    reply_markup: o("Inline tugmalar: {inline_keyboard:[[{text,callback_data|url}]]}"),
    message_thread_id: n("Topic ID (forum guruhlar uchun)"),
    reply_to_message_id: n("Javob beriladigan xabar ID"),
    disable_notification: { type: "boolean" },
  }, ["chat_id", "text"]),
  tool("send_photo", "Rasm yuborish (URL yoki file_id)", "sendPhoto", {
    chat_id: chat, photo: s("Rasm URL yoki file_id"), caption: s("Izoh"),
    parse_mode: s("HTML yoki MarkdownV2"), reply_markup: o("Inline tugmalar"),
    message_thread_id: n("Topic ID"),
  }, ["chat_id", "photo"]),
  tool("send_document", "Fayl yuborish (URL yoki file_id)", "sendDocument", {
    chat_id: chat, document: s("Fayl URL yoki file_id"), caption: s("Izoh"),
    message_thread_id: n("Topic ID"),
  }, ["chat_id", "document"]),
  tool("edit_message_text", "Yuborilgan xabar matnini tahrirlash", "editMessageText", {
    chat_id: chat, message_id: n("Xabar ID"), text: s("Yangi matn"),
    parse_mode: s("HTML yoki MarkdownV2"), reply_markup: o("Inline tugmalar"),
  }, ["chat_id", "message_id", "text"]),
  tool("delete_message", "Xabarni o'chirish", "deleteMessage", {
    chat_id: chat, message_id: n("Xabar ID"),
  }, ["chat_id", "message_id"]),
  tool("forward_message", "Xabarni uzatish", "forwardMessage", {
    chat_id: chat, from_chat_id: chat, message_id: n("Xabar ID"),
  }, ["chat_id", "from_chat_id", "message_id"]),
  tool("pin_chat_message", "Xabarni qadash", "pinChatMessage", {
    chat_id: chat, message_id: n("Xabar ID"),
  }, ["chat_id", "message_id"]),
  tool("get_chat", "Chat/guruh/kanal ma'lumoti", "getChat", { chat_id: chat }, ["chat_id"]),
  tool("get_chat_member", "A'zo holati", "getChatMember", {
    chat_id: chat, user_id: n("Foydalanuvchi ID"),
  }, ["chat_id", "user_id"]),
  tool("ban_chat_member", "A'zoni ban qilish", "banChatMember", {
    chat_id: chat, user_id: n("Foydalanuvchi ID"), until_date: n("Unix vaqt (ixtiyoriy)"),
  }, ["chat_id", "user_id"]),
  tool("unban_chat_member", "Banni olib tashlash", "unbanChatMember", {
    chat_id: chat, user_id: n("Foydalanuvchi ID"), only_if_banned: { type: "boolean" },
  }, ["chat_id", "user_id"]),
  tool("get_updates", "Yangi xabarlarni olish (webhook o'rnatilgan bo'lsa ishlamaydi; avval delete_webhook)", "getUpdates", {
    offset: n("Oxirgi update_id + 1"), limit: n("1-100"),
  }),
  tool("get_webhook_info", "Webhook holati", "getWebhookInfo"),
  tool("set_webhook", "Webhook o'rnatish", "setWebhook", {
    url: s("HTTPS webhook URL"), secret_token: s("Ixtiyoriy secret"),
  }, ["url"]),
  tool("delete_webhook", "Webhookni o'chirish", "deleteWebhook", {
    drop_pending_updates: { type: "boolean" },
  }),
  tool("get_file_link", "file_id bo'yicha yuklab olish havolasi (token havolada bo'ladi, ehtiyot bo'ling)", "getFile", {
    file_id: s("file_id"),
  }, ["file_id"]),
  tool("call_api", "Istalgan Telegram Bot API metodini chaqirish (yuqoridagilarda yo'q bo'lsa)", null, {
    method: s("Metod nomi, masalan sendPoll, createForumTopic"),
    params: o("Metod parametrlari (JSON)"),
  }, ["method"]),
];

const emojiList = { type: "array", items: { type: "string" }, description: "Emoji'lar ro'yxati (1-20 ta)" };
const stickerFmt = s("static, animated yoki video");
const fileContent = {
  filename: s("Fayl nomi (kengaytma bilan, masalan sticker.webp)"),
  content: s("Fayl mazmuni (base64 yoki matn; ~4 MB gacha)"),
  encoding: s("base64 (default) yoki utf-8"),
};

TOOLS.push(
  tool("download_file", "file_id bo'yicha faylni yuklab olish: matn bo'lsa matnini, bo'lmasa base64 (3 MB gacha) qaytaradi. Token javobda ko'rinmaydi", "getFile", {
    file_id: s("Telegram file_id"), max_chars: n("Matn uchun eng ko'p belgi (default 20000)"),
  }, ["file_id"]),
  tool("send_file", "Fayl mazmunini to'g'ridan-to'g'ri yuklab yuborish (URL/file_id kerak emas): hujjat, rasm, audio, video, animatsiya yoki ovoz", "sendDocument", {
    chat_id: chat, ...fileContent, kind: s("document (default), photo, audio, video, animation yoki voice"), caption: s("Izoh"),
    parse_mode: s("HTML yoki MarkdownV2"), message_thread_id: n("Topic ID"), reply_to_message_id: n("Javob beriladigan xabar ID"),
  }, ["chat_id", "filename", "content"]),
  tool("get_sticker_set", "Sticker yoki emoji paketi haqida: sarlavha, turi, hamma stikerlar (file_id, emoji)", "getStickerSet", { name: s("Paket nomi (t.me/addstickers/NOM dagi NOM)") }, ["name"]),
  tool("upload_sticker_file", "Stiker faylini Telegram'ga yuklab, file_id olish (keyin create_sticker_set/add_sticker_to_set da ishlatiladi)", "uploadStickerFile", {
    user_id: n("Paket egasining Telegram user ID"), sticker_format: stickerFmt, ...fileContent,
  }, ["user_id", "sticker_format", "filename", "content"]),
  tool("create_sticker_set", "Yangi sticker paket yaratish (stikerlar file_id bilan). Paket nomi _by_<bot_username> bilan tugashi shart", "createNewStickerSet", {
    user_id: n("Paket egasining user ID"), name: s("Paket nomi (a-z, 0-9, _; _by_<bot_username> bilan tugasin)"), title: s("Sarlavha (1-64 belgi)"),
    stickers: { type: "array", items: { type: "object" }, description: "[{sticker:file_id, format:static|animated|video, emoji_list:[...]}]" },
    sticker_type: s("regular (default), mask yoki custom_emoji"),
  }, ["user_id", "name", "title", "stickers"]),
  tool("create_sticker_set_upload", "Yangi sticker paketni FAYLLARDAN bevosita yaratish (bitta chaqiruvda yuklaydi). name oxiriga _by_<bot_username> o'zi qo'shiladi", "createNewStickerSet", {
    user_id: n("Paket egasining user ID"), name: s("Paket nomi (a-z, 0-9, _)"), title: s("Sarlavha"), sticker_type: s("regular (default), mask yoki custom_emoji"),
    stickers: { type: "array", items: { type: "object", properties: { filename: s("Fayl nomi"), content: s("base64 mazmun"), format: stickerFmt, emoji_list: emojiList }, required: ["filename", "content", "format", "emoji_list"] }, description: "Stiker fayllari (jami ~4 MB gacha)" },
  }, ["user_id", "name", "title", "stickers"]),
  tool("add_sticker_to_set", "Mavjud paketga stiker qo'shish (stiker file_id bilan)", "addStickerToSet", {
    user_id: n("Paket egasining user ID"), name: s("Paket nomi"), sticker: o("{sticker:file_id, format:static|animated|video, emoji_list:[...]}"),
  }, ["user_id", "name", "sticker"]),
  tool("add_sticker_file_to_set", "Mavjud paketga FAYLDAN stiker qo'shish (yuklab, qo'shadi)", "addStickerToSet", {
    user_id: n("Paket egasining user ID"), name: s("Paket nomi"), ...fileContent, format: stickerFmt, emoji_list: emojiList,
  }, ["user_id", "name", "filename", "content", "format", "emoji_list"]),
  tool("set_sticker_set_title", "Sticker paket sarlavhasini o'zgartirish", "setStickerSetTitle", { name: s("Paket nomi"), title: s("Yangi sarlavha") }, ["name", "title"]),
  tool("set_sticker_emoji_list", "Stikerga biriktirilgan emoji'larni o'zgartirish", "setStickerEmojiList", { sticker: s("Stiker file_id"), emoji_list: emojiList }, ["sticker", "emoji_list"]),
  tool("set_sticker_position_in_set", "Stikerni paket ichida boshqa o'ringa ko'chirish", "setStickerPositionInSet", { sticker: s("Stiker file_id"), position: n("Yangi o'rin (0 dan)") }, ["sticker", "position"]),
  tool("delete_sticker_from_set", "Stikerni paketdan o'chirish (tasdiq kerak)", "deleteStickerFromSet", { sticker: s("Stiker file_id") }, ["sticker"]),
  tool("delete_sticker_set", "Bot yaratgan sticker paketni butunlay o'chirish (tasdiq kerak)", "deleteStickerSet", { name: s("Paket nomi") }, ["name"]),
);

// Ma'lumotni o'chiradigan yoki a'zolik/ruxsatlarni o'zgartiradigan metodlar tasdiq (confirm) talab qiladi
const TG_DESTRUCTIVE = /^(delete|ban|kick|revoke|restrict|promote|leave|logOut$|close$)/;
for (const t of TOOLS) {
  if (t.method && TG_DESTRUCTIVE.test(t.method)) t.inputSchema.properties.confirm = confirmP;
  if (t.name === "call_api") t.inputSchema.properties.confirm = confirmP;
}

const BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));

const MIME = { webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webm: "video/webm", mp4: "video/mp4", tgs: "application/x-tgsticker", pdf: "application/pdf", zip: "application/zip", json: "application/json", txt: "text/plain", mp3: "audio/mpeg", ogg: "audio/ogg" };
const MAX_UPLOAD = 4.5 * 1024 * 1024;
const FILENAME_RE = /^[A-Za-z0-9_.\- ()]{1,100}$/;

function payloadBytes(a) {
  if (!FILENAME_RE.test(String(a.filename || ""))) throw new Error("filename noto'g'ri (harf, raqam, . _ - bo'lsin)");
  if (a.content === undefined) throw new Error("content bo'sh");
  const bytes = a.encoding === "utf-8" ? new TextEncoder().encode(String(a.content)) : b64bytes(a.content);
  if (bytes.length > MAX_UPLOAD) throw new Error("Fayl 4.5 MB dan katta (so'rov hajmi cheklovi)");
  return { bytes, type: MIME[String(a.filename).split(".").pop().toLowerCase()] || "application/octet-stream", filename: a.filename };
}
function tgDone(text, token, isError) {
  let out = String(text).split(token).join("***");
  if (out.length > MAX_OUT) out = out.slice(0, MAX_OUT) + "\n...(qirqildi)";
  return { content: [{ type: "text", text: out }], isError: !!isError };
}
async function tgForm(token, method, fields, files) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    fd.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  for (const f of files) fd.append(f.field, new Blob([f.bytes], { type: f.type }), f.filename);
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", body: fd });
  return tgDone(await res.text(), token, !res.ok);
}
async function tgJson(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { res, text: await res.text() };
}

async function runUpload(name, token, a) {
  switch (name) {
    case "send_file": {
      const kinds = { document: "sendDocument", photo: "sendPhoto", audio: "sendAudio", video: "sendVideo", animation: "sendAnimation", voice: "sendVoice" };
      const kind = a.kind || "document";
      if (!kinds[kind]) throw new Error("kind: document, photo, audio, video, animation yoki voice");
      const f = payloadBytes(a);
      return tgForm(token, kinds[kind], { chat_id: a.chat_id, caption: a.caption, parse_mode: a.parse_mode, message_thread_id: a.message_thread_id, reply_to_message_id: a.reply_to_message_id }, [{ field: kind, ...f }]);
    }
    case "upload_sticker_file": {
      const f = payloadBytes(a);
      return tgForm(token, "uploadStickerFile", { user_id: a.user_id, sticker_format: a.sticker_format }, [{ field: "sticker", ...f }]);
    }
    case "add_sticker_file_to_set": {
      const f = payloadBytes(a);
      const sticker = { sticker: "attach://file0", format: a.format, emoji_list: a.emoji_list };
      return tgForm(token, "addStickerToSet", { user_id: a.user_id, name: a.name, sticker }, [{ field: "file0", ...f }]);
    }
    case "create_sticker_set_upload": {
      const list = Array.isArray(a.stickers) ? a.stickers : [];
      if (!list.length) throw new Error("stickers bo'sh");
      if (list.length > 50) throw new Error("Bir chaqiruvda eng ko'pi 50 ta stiker");
      let total = 0;
      const files = list.map((st, i) => { const f = payloadBytes(st); total += f.bytes.length; return { field: "file" + i, ...f }; });
      if (total > MAX_UPLOAD) throw new Error("Stikerlar jami 4.5 MB dan katta: bir necha qismga bo'lib, add_sticker_file_to_set bilan qo'shing");
      let setName = String(a.name || "");
      const me = await tgJson(token, "getMe", {});
      const uname = JSON.parse(me.text)?.result?.username;
      if (uname && !setName.toLowerCase().endsWith("_by_" + uname.toLowerCase())) setName += "_by_" + uname;
      const stickers = list.map((st, i) => ({ sticker: "attach://file" + i, format: st.format, emoji_list: st.emoji_list }));
      return tgForm(token, "createNewStickerSet", { user_id: a.user_id, name: setName, title: a.title, sticker_type: a.sticker_type, stickers }, files);
    }
    case "download_file": {
      const g = await tgJson(token, "getFile", { file_id: a.file_id });
      const info = JSON.parse(g.text);
      if (!g.res.ok || !info.ok) return tgDone(g.text, token, true);
      const path = String(info.result.file_path || "");
      if (!/^[A-Za-z0-9_\-./]+$/.test(path) || path.includes("..")) throw new Error("file_path noto'g'ri");
      const res = await fetch(`https://api.telegram.org/file/bot${token}/${path}`);
      if (!res.ok) return tgDone(`Fayl yuklanmadi: HTTP ${res.status}`, token, true);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const text = tryText(bytes);
      const max = Math.min(a.max_chars || 20000, 100000);
      if (text !== null) return tgDone(`${path} (${bytes.length} bytes)\n-----\n${text.slice(0, max)}${text.length > max ? "\n...(qirqildi)" : ""}`, token, false);
      if (bytes.length <= 3 * 1024 * 1024) return tgDone(JSON.stringify({ file_path: path, size: bytes.length, base64: bytesB64(bytes) }), token, false);
      return tgDone(JSON.stringify({ file_path: path, size: bytes.length, note: "Binary fayl 3 MB dan katta: base64 ko'rsatilmadi" }), token, false);
    }
  }
}
const UPLOAD_TOOLS = new Set(["send_file", "upload_sticker_file", "add_sticker_file_to_set", "create_sticker_set_upload", "download_file"]);

export async function runTelegram(name, args = {}) {
  const t = BY_NAME[name];
  if (!t) throw new Error("Noma'lum tool: " + name);
  const { token, confirm, ...rest } = args;
  if (!token || !TOKEN_RE.test(token)) throw new Error("Token noto'g'ri formatda");
  if (UPLOAD_TOOLS.has(name)) return runUpload(name, token, rest);

  let method = t.method;
  let body = rest;
  if (name === "call_api") {
    method = String(rest.method || "");
    if (!/^[A-Za-z]{3,40}$/.test(method)) throw new Error("Metod nomi noto'g'ri");
    body = rest.params || {};
  }
  if (TG_DESTRUCTIVE.test(method)) needConfirm({ confirm }, `Telegram '${method}' amali ma'lumot yoki a'zolik/ruxsatlarni o'chiradi yoki o'zgartiradi`);
  if (name === "get_updates") body = { timeout: 0, ...rest };

  const { res, text } = await tgJson(token, method, body);
  return tgDone(text, token, !res.ok);
}
