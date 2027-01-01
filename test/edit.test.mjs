import { test } from "node:test";
import assert from "node:assert/strict";
import { call, text, stubFetch, J, GH, fresh } from "./helpers.mjs";
import { applyEdits } from "../lib/gh-edit.mjs";

test("applyEdits: almashtiradi, $ belgilarini buzmaydi, CRLF saqlanadi", () => {
  assert.equal(applyEdits("a\nb\nc", [{ old_text: "b", new_text: "$&$1" }]).text, "a\n$&$1\nc");
  assert.equal(applyEdits("a\r\nb\r\n", [{ old_text: "a\nb", new_text: "x\ny" }]).text, "x\r\ny\r\n");
  assert.throws(() => applyEdits("aa aa", [{ old_text: "aa", new_text: "b" }]), /bir necha/);
  assert.throws(() => applyEdits("abc", [{ old_text: "z", new_text: "b" }]), /topilmadi/);
});

test("gh_edit_file: bitta commit, fayl rejimi saqlanadi", async () => {
  fresh();
  const s = stubFetch(({ method, host, path }) => {
    if (host === "raw.githubusercontent.com") return new Response("salom dunyo\n");
    if (path.includes("/git/ref/heads/")) return J({ object: { sha: "a".repeat(40) } });
    if (method === "GET" && path.includes("/git/trees/")) return J({ tree: [{ path: "f.sh", type: "blob", mode: "100755" }] });
    if (method === "GET") return J({ tree: { sha: "t" } });
    return J({ sha: "n".repeat(40) });
  });
  try {
    const r = await call("gh_edit_file", { token: GH, owner: "o", repo: "r", branch: "main", path: "d/f.sh", edits: [{ old_text: "dunyo", new_text: "olam" }] });
    assert.ok(!r.isError, text(r));
    assert.equal(s.log.find((x) => x.path.endsWith("/git/blobs")).json.content, "salom olam\n");
    assert.equal(s.log.find((x) => x.method === "POST" && x.path.endsWith("/git/trees")).json.tree[0].mode, "100755");
    assert.equal(s.log.find((x) => x.method === "PATCH").json.force, false);
  } finally { s.restore(); }
});
