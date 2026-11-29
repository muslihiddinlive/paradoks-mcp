import { test } from "node:test";
import assert from "node:assert/strict";
import nacl from "../lib/vendor/nacl-fast.cjs";
import blake from "../lib/vendor/blake2b.cjs";
import { call, text, stubFetch, J, GH, fresh } from "./helpers.mjs";

const A = (a) => ({ token: GH, owner: "o", repo: "r", ...a });
const SHA = (c) => c.repeat(40);

function ghRoute(state = {}) {
  return ({ method: m, path, json }) => {
    if (m === "GET" && path === "/repos/o/r") return J({ default_branch: "main", size: 1, private: false, id: 77, full_name: "o/r" });
    if (m === "GET" && path === "/repos/o/r/git/ref/heads/main") return state.empty ? J({ message: "Git Repository is empty." }, 409) : J({ object: { sha: SHA("b") } });
    if (m === "GET" && path.startsWith("/repos/o/r/git/ref/heads/feat")) return state.noBranch ? J({ message: "Not Found" }, 404) : J({ object: { sha: SHA("c") } });
    if (m === "POST" && path === "/repos/o/r/git/refs") return J({ ref: json.ref }, 201);
    if (m === "GET" && path === `/repos/o/r/git/commits/${SHA("b")}`) return J({ tree: { sha: "t0" } });
    if (m === "GET" && path === "/repos/o/r/git/trees/t0") return J({ truncated: false, tree: [
      { path: "old/a.txt", type: "blob", mode: "100644", sha: "s1" }, { path: "old/sub/b.txt", type: "blob", mode: "100755", sha: "s2" }, { path: "keep.txt", type: "blob", mode: "100644", sha: "s3" }] });
    if (m === "POST" && path === "/repos/o/r/git/blobs") return J({ sha: "blob" + Math.random().toString(36).slice(2, 8) }, 201);
    if (m === "POST" && path === "/repos/o/r/git/trees") return J({ sha: "newtree" }, 201);
    if (m === "POST" && path === "/repos/o/r/git/commits") return J({ sha: "newcommit", html_url: "http://c" }, 201);
    if (m === "PATCH" && path.startsWith("/repos/o/r/git/refs/heads/")) return J({}, 200);
    if (path.startsWith("/repos/o/r/contents/")) return m === "GET" ? J({ message: "Not Found" }, 404) : J({ commit: { sha: "cc" }, content: { html_url: "http://f" } }, 201);
    return state.extra?.({ method: m, path, json });
  };
}

test("gh_push_files: bitta commit, base64, executable, deletes", async () => {
  fresh();
  const s = stubFetch(ghRoute());
  try {
    const r = await call("gh_push_files", A({ message: "m", files: [{ path: "a.txt", content: "salom" }, { path: "i.png", content: "iVBORw0=", encoding: "base64" }, { path: "run.sh", content: "#!/bin/sh", executable: true }], deletes: ["x/del.txt"] }));
    assert.ok(!r.isError, text(r));
    const blobs = s.log.filter((l) => l.path.endsWith("/git/blobs"));
    const tree = s.log.find((l) => l.path.endsWith("/git/trees") && l.method === "POST").json;
    assert.equal(blobs.length, 3);
    assert.ok(blobs.some((b) => b.json.encoding === "base64") && blobs.some((b) => b.json.encoding === "utf-8"));
    assert.ok(tree.tree.some((e) => e.path === "run.sh" && e.mode === "100755"));
    assert.ok(tree.tree.some((e) => e.path === "x/del.txt" && e.sha === null));
    assert.equal(tree.base_tree, "t0");
    assert.ok(s.log.every((l) => l.headers.authorization === "Bearer " + GH));
  } finally { s.restore(); }
});

test("gh_push_files: force, '..' rad; yangi branch; bo'sh repo", async () => {
  fresh();
  const st = { noBranch: true };
  const s = stubFetch(ghRoute(st));
  try {
    let r = await call("gh_push_files", A({ files: [{ path: "a", content: "b" }], force: true }));
    assert.ok(r.isError && /force/.test(text(r)));
    r = await call("gh_push_files", A({ files: [{ path: "../x", content: "b" }] }));
    assert.ok(r.isError);
    s.log.length = 0;
    r = await call("gh_push_files", A({ branch: "feat/x", files: [{ path: "a", content: "b" }] }));
    const mk = s.log.find((l) => l.method === "POST" && l.path.endsWith("/git/refs"));
    assert.ok(!r.isError && mk.json.ref === "refs/heads/feat/x" && mk.json.sha === SHA("b"));
    st.empty = true; s.log.length = 0;
    r = await call("gh_push_files", A({ files: [{ path: "README.md", content: "hi" }] }));
    assert.ok(!r.isError && s.log.some((l) => l.method === "PUT" && l.path === "/repos/o/r/contents/README.md"));
  } finally { s.restore(); }
});

test("gh_move_files: papka va fayl bitta commitda", async () => {
  fresh();
  const s = stubFetch(ghRoute());
  try {
    let r = await call("gh_move_files", A({ moves: [{ from: "old", to: "new" }, { from: "keep.txt", to: "docs/keep.txt" }] }));
    assert.ok(!r.isError, text(r));
    const t = s.log.find((l) => l.path.endsWith("/git/trees") && l.method === "POST").json.tree;
    assert.ok(t.some((e) => e.path === "new/a.txt" && e.sha === "s1"));
    assert.ok(t.some((e) => e.path === "new/sub/b.txt" && e.mode === "100755"));
    assert.ok(t.some((e) => e.path === "old/a.txt" && e.sha === null));
    assert.ok(t.some((e) => e.path === "docs/keep.txt" && e.sha === "s3"));
    r = await call("gh_move_files", A({ moves: [{ from: "yoq", to: "z" }] }));
    assert.ok(r.isError && /Topilmadi/.test(text(r)));
  } finally { s.restore(); }
});

test("gh tasdiq himoyasi va token talabi", async () => {
  fresh();
  const s = stubFetch(ghRoute());
  try {
    const guarded = [["gh_delete_repo", { confirm_name: "r" }], ["gh_delete_branch", { name: "x" }], ["gh_merge_pull", { number: 1 }], ["gh_delete_file", { path: "a" }], ["gh_delete_release", { tag: "v1" }],
      ["gh_add_collaborator", { username: "bob" }], ["gh_update_repo", { private: false }], ["gh_update_repo", { archived: true }], ["gh_delete_gist", { gist_id: "abc" }], ["gh_delete_webhook", { hook_id: 1 }],
      ["gh_delete_secret", { name: "TOKEN" }], ["gh_set_branch_protection", { branch: "main", required_reviews: 1 }], ["gh_pages_set", { action: "enable" }],
      ["gh_graphql", { query: "mutation { deleteRepository(input:{}) { clientMutationId } }" }], ["gh_api", { method: "DELETE", path: "/repos/o/r" }]];
    for (const [n, x] of guarded) {
      s.log.length = 0;
      const q = await call(n, A(x));
      assert.ok(q.isError && /TASDIQ/.test(text(q)) && s.log.length === 0, `${n} bloklanmadi`);
    }
    for (const n of ["gh_push_files", "gh_create_repo", "gh_whoami", "gh_get_job_logs", "gh_set_secret", "gh_diagnose_run"]) {
      const q = await call(n, { owner: "o", repo: "r", name: "x", value: "y", job_id: 1 });
      assert.ok(q.isError && /token kerak/.test(text(q)), n);
    }
    const q = await call("gh_delete_repo", A({ confirm: true, confirm_name: "boshqa" }));
    assert.ok(q.isError && /confirm_name/.test(text(q)));
  } finally { s.restore(); }
});

test("gh_set_secret: qiymat sealed-box bilan shifrlanadi (ochib tekshirildi), ochiq matn yuborilmaydi", async () => {
  fresh();
  const kp = nacl.box.keyPair();
  const SECRET = "juda-maxfiy-qiymat-123";
  let put;
  const s = stubFetch(({ method, path, json }) => {
    if (method === "GET" && path === "/repos/o/r/actions/secrets/public-key") return J({ key_id: "k1", key: Buffer.from(kp.publicKey).toString("base64") });
    if (method === "PUT" && path === "/repos/o/r/actions/secrets/BOT_TOKEN") { put = json; return J({}, 201); }
  });
  try {
    const r = await call("gh_set_secret", A({ name: "BOT_TOKEN", value: SECRET }));
    assert.ok(!r.isError, text(r));
    assert.ok(!JSON.stringify(s.log).includes(SECRET), "ochiq matn so'rovda ketdi");
    assert.equal(put.key_id, "k1");
    const sealed = new Uint8Array(Buffer.from(put.encrypted_value, "base64"));
    const epk = sealed.slice(0, 32), box = sealed.slice(32);
    const ni = new Uint8Array(64); ni.set(epk, 0); ni.set(kp.publicKey, 32);
    const opened = nacl.box.open(box, blake.blake2b(ni, undefined, 24), epk, kp.secretKey);
    assert.equal(new TextDecoder().decode(opened), SECRET);
    for (const bad of ["GITHUB_X", "1abc", "a b"]) assert.ok((await call("gh_set_secret", A({ name: bad, value: "v" }))).isError, bad);
  } finally { s.restore(); }
});

test("gh_diagnose_run: oxirgi yiqilgan run, xato satrlari va log oxiri", async () => {
  fresh();
  const s = stubFetch(({ method, path, search }) => {
    if (path === "/repos/o/r/actions/runs" && /status=failure/.test(search)) return J({ workflow_runs: [{ id: 9, name: "CI", status: "completed", conclusion: "failure", head_branch: "main", head_sha: SHA("d"), event: "push", run_attempt: 1, head_commit: { message: "fix\nx" }, html_url: "http://run" }] });
    if (path === "/repos/o/r/actions/runs/9/jobs") return J({ jobs: [{ id: 5, name: "build", conclusion: "failure", steps: [{ name: "Install", conclusion: "success" }, { name: "Test", conclusion: "failure" }] }, { id: 6, name: "lint", conclusion: "success", steps: [] }] });
    if (path === "/repos/o/r/actions/jobs/5/logs") return new Response("2026-01-01T00:00:00.0000000Z npm ERR! code E404\n2026-01-01T00:00:01.0000000Z \u001b[31m##[error]Process completed with exit code 1.\u001b[0m\nlast line", { status: 200 });
  });
  try {
    const r = await call("gh_diagnose_run", A({}));
    const t = text(r);
    assert.ok(!r.isError, t);
    assert.match(t, /Run #9/); assert.match(t, /Yiqilgan qadam: Test/); assert.match(t, /npm ERR! code E404/); assert.match(t, /Process completed with exit code 1/);
    assert.ok(!t.includes("\u001b[") && !t.includes("2026-01-01T"), "ANSI/timestamp tozalanmadi");
  } finally { s.restore(); }
});

test("branch himoyasi, Pages, webhook, upload asset, alerts so'rov shakllari", async () => {
  fresh();
  const s = stubFetch(({ method, path, json, host }) => {
    if (host === "uploads.github.com") return J({ id: 3, name: "app.apk", size: 3, content_type: "x", browser_download_url: "http://d" }, 201);
    if (method === "GET" && path === "/repos/o/r/releases/tags/v1") return J({ id: 42 });
    if (method === "PUT" && path === "/repos/o/r/branches/main/protection") return J({});
    if (method === "POST" && path === "/repos/o/r/pages") return J({}, 201);
    if (method === "POST" && path === "/repos/o/r/hooks") return J({ id: 1, config: { url: json.config.url }, events: json.events, active: true }, 201);
    if (method === "GET" && path === "/repos/o/r/dependabot/alerts") return J({ message: "Dependabot alerts are disabled" }, 403);
    if (method === "GET" && path === "/repos/o/r/branches/dev/protection") return J({ message: "Branch not protected" }, 404);
  });
  try {
    let r = await call("gh_set_branch_protection", A({ branch: "main", confirm: true, required_reviews: 2, status_checks: ["ci"], enforce_admins: true }));
    let req = s.log.find((l) => l.method === "PUT" && l.path.endsWith("/protection")).json;
    assert.ok(!r.isError && req.required_pull_request_reviews.required_approving_review_count === 2 && req.required_status_checks.contexts[0] === "ci" && req.enforce_admins === true && req.restrictions === null);
    r = await call("gh_pages_set", A({ action: "enable", branch: "main", path: "/docs", confirm: true }));
    req = s.log.find((l) => l.path === "/repos/o/r/pages").json;
    assert.deepEqual(req.source, { branch: "main", path: "/docs" });
    r = await call("gh_create_webhook", A({ url: "https://bot.example/hook", events: ["push", "release"] }));
    assert.ok(!r.isError && !(await call("gh_create_webhook", A({ url: "http://insecure/hook" }))).isError === false);
    r = await call("gh_upload_release_asset", A({ tag: "v1", name: "app.apk", content: "AQID", encoding: "base64" }));
    const up = s.log.find((l) => l.host === "uploads.github.com");
    assert.ok(!r.isError && up.path === "/repos/o/r/releases/42/assets" && up.search === "?name=app.apk" && up.headers["content-type"] === "application/vnd.android.package-archive", text(r));
    r = await call("gh_upload_release_asset", A({ tag: "v1", name: "a.zip", from_url: "https://evil.example/x.zip" }));
    assert.ok(r.isError && /faqat shu manzillardan/.test(text(r)));
    r = await call("gh_upload_release_asset", A({ tag: "v1", name: "../x", content: "a" }));
    assert.ok(r.isError);
    r = await call("gh_list_security_alerts", A({ kind: "dependabot" }));
    assert.ok(!r.isError && /available": false/.test(text(r)));
    r = await call("gh_get_branch_protection", A({ branch: "dev" }));
    assert.match(text(r), /"protected": false/);
  } finally { s.restore(); }
});

test("token xato matnidan maskalanadi; limit tugayotganda GitHub bosilmaydi", async () => {
  fresh();
  let n = 0;
  const s = stubFetch(() => { n++; return new Response(JSON.stringify({ message: `xato ${GH}` }), { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 600) } }); });
  try {
    let r = await call("gh_whoami", { token: GH });
    assert.ok(r.isError && !text(r).includes(GH) && /rate limit/.test(text(r)));
    const before = n;
    r = await call("gh_get_user", { token: GH, username: "x" });
    assert.ok(r.isError && /limiti tugayapti/.test(text(r)));
    assert.equal(n, before, "limit tugagach ham so'rov yuborildi");
  } finally { s.restore(); fresh(); }
});

test("GET keshi: bir xil o'qish ikkinchi marta tarmoqqa chiqmaydi; yozgandan keyin kesh tozalanadi", async () => {
  fresh();
  let gets = 0;
  const s = stubFetch(({ method, path }) => {
    if (method === "GET" && path === "/repos/o/r") { gets++; return J({ default_branch: "main", size: 1, stargazers_count: 1 }); }
    if (method === "GET" && path === "/repos/o/r/languages") return J({ JavaScript: 10 });
    if (method === "PATCH" && path === "/repos/o/r") return J({ full_name: "o/r", default_branch: "main" });
  });
  try {
    await call("gh_repo_info", A({})); await call("gh_repo_info", A({}));
    assert.equal(gets, 1);
    await call("gh_update_repo", A({ description: "yangi", confirm: true }));
    await call("gh_repo_info", A({}));
    assert.equal(gets, 2);
  } finally { s.restore(); fresh(); }
});
