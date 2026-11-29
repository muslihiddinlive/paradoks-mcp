// Tokensiz rejim: reponi codeload.github.com dan ZIP qilib olib, ichidan o'qiydi.
// GitHub API limitiga (tokensiz 60/soat) umuman tegmaydi. Faqat standart Web API'lar ishlatiladi.
import { enc } from "./gh-core.mjs";

const CODELOAD = "https://codeload.github.com";
export const MAX_ZIP = 40 * 1024 * 1024;

async function inflateRaw(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function fetchZip(token, o, r, ref) {
  const refPath = ref ? String(ref).split("/").map(enc).join("/") : "HEAD";
  const headers = { "user-agent": "paradoks-mcp" };
  if (token) headers.authorization = "token " + token;
  const res = await fetch(`${CODELOAD}/${o}/${r}/zip/${refPath}`, { headers });
  if (!res.ok) throw new Error(`ZIP ${res.status}${res.status === 404 ? " (repo/branch yo'q yoki private: private uchun token kerak)" : ""}`);
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_ZIP) throw new Error(`Repo arxivi juda katta (${Math.round(len / 1048576)} MB > ${MAX_ZIP / 1048576} MB)`);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_ZIP) { await reader.cancel(); throw new Error(`Repo arxivi juda katta (> ${MAX_ZIP / 1048576} MB)`); }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  return parseZip(buf);
}

// ZIP markaziy katalogini o'qiydi; fayl mazmuni faqat kerak bo'lganda ochiladi (read)
export function parseZip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  }
  if (e < 0) throw new Error("ZIP buzilgan (markaziy katalog topilmadi)");
  const count = dv.getUint16(e + 10, true);
  const cdOff = dv.getUint32(e + 16, true);
  const cmtLen = dv.getUint16(e + 20, true);
  const comment = new TextDecoder().decode(buf.subarray(e + 22, e + 22 + cmtLen)).trim();
  const sha = /^[0-9a-f]{40}$/.test(comment) ? comment : null;
  const td = new TextDecoder();
  const files = [];
  let p = cdOff;
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = td.decode(buf.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith("/")) continue;
    const slash = name.indexOf("/");
    const path = slash >= 0 ? name.slice(slash + 1) : name; // ildiz papka (repo-sha/) ni olib tashlaymiz
    if (!path) continue;
    files.push({
      path, size: usize,
      read: async () => {
        const st = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
        const data = buf.subarray(st, st + csize);
        if (method === 0) return data;
        if (method === 8) return inflateRaw(data);
        throw new Error("ZIP siqish usuli qo'llab-quvvatlanmaydi");
      },
    });
  }
  return { sha, files };
}
