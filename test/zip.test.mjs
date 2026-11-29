import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { parseZip } from "../lib/gh-zip.mjs";
import { call, text, stubFetch, J, fresh } from "./helpers.mjs";

// kichik ZIP yasovchi (deflate va stored)
function makeZip(entries, comment = "") {
  const parts = [], central = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name), raw = Buffer.from(e.data ?? "");
    const method = e.stored || e.name.endsWith("/") ? 0 : 8;
    const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    parts.push(lh, name, data);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central), cm = Buffer.from(comment);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16); end.writeUInt16LE(cm.length, 20);
  return Buffer.concat([...parts, cd, end, cm]);
}

test("parseZip: ildiz papka olib tashlanadi, deflate va stored o'qiladi, sha izohdan olinadi", async () => {
  const sha = "a".repeat(40);
  const buf = makeZip([{ name: "repo-main/" }, { name: "repo-main/README.md", data: "# salom\nuzun ".repeat(50) }, { name: "repo-main/src/a.js", data: "x=1", stored: true }, { name: "repo-main/ü.txt", data: "unicode" }], sha);
  const z = parseZip(new Uint8Array(buf));
  assert.equal(z.sha, sha);
  assert.deepEqual(z.files.map((f) => f.path), ["README.md", "src/a.js", "ü.txt"]);
  assert.equal(new TextDecoder().decode(await z.files[1].read()), "x=1");
  assert.ok(new TextDecoder().decode(await z.files[0].read()).startsWith("# salom"));
  assert.throws(() => parseZip(new Uint8Array([1, 2, 3, 4])), /ZIP/);
});

test("gh_clone tokensiz: ZIP orqali o'qiydi, API'ga umuman murojaat qilmaydi", async () => {
  fresh();
  const zip = makeZip([{ name: "r-main/" }, { name: "r-main/README.md", data: "# Salom" }, { name: "r-main/src/app.py", data: "print(1)\n" }, { name: "r-main/logo.png", data: "xx" }, { name: "r-main/node_modules/x/i.js", data: "no" }], "b".repeat(40));
  const s = stubFetch(({ host }) => (host === "codeload.github.com" ? new Response(zip) : null));
  try {
    let r = await call("gh_clone", { owner: "o", repo: "r" });
    const t = text(r);
    assert.ok(!r.isError, t);
    assert.ok(s.log.every((l) => l.host === "codeload.github.com"), "API ga so'rov ketdi");
    assert.match(t, /===== README.md/); assert.match(t, /print\(1\)/);
    assert.ok(!/logo\.png \(/.test(t.split("## Fayllar")[1]?.split("=====")[0] || "") && !t.includes("no\n"), "binary/node_modules tashlanmadi");
    assert.match(t, /bbbbbbb/);
    r = await call("gh_grep", { owner: "o", repo: "r", pattern: "print" });
    assert.match(text(r), /src\/app\.py:1: print\(1\)/);
    r = await call("gh_get_tree", { owner: "o", repo: "r", prefix: "src/" });
    assert.match(text(r), /src\/app\.py/);
    assert.ok(!/README/.test(text(r)));
  } finally { s.restore(); }
});

test("gh_get_file tokensiz: raw orqali o'qiydi; topilmasa aniq xabar", async () => {
  fresh();
  const s = stubFetch(({ host, path }) => host === "raw.githubusercontent.com" && path === "/o/r/HEAD/a.txt" ? new Response("mazmun\nikkinchi") : host === "raw.githubusercontent.com" ? new Response("", { status: 404 }) : J({ message: "API rate limit exceeded" }, 403));
  try {
    let r = await call("gh_get_file", { owner: "o", repo: "r", path: "a.txt", start_line: 2 });
    assert.match(text(r), /ikkinchi/); assert.ok(!/mazmun\nikkinchi/.test(text(r).split("-----")[1]));
    r = await call("gh_get_file", { owner: "o", repo: "r", path: "yoq.txt" });
    assert.ok(r.isError && /Fayl topilmadi/.test(text(r)), text(r));
  } finally { s.restore(); }
});
