import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { call, text, stubFetch, J, GH, fresh } from "./helpers.mjs";

const URL1 = "https://quiet-river-1234.trycloudflare.com";
const KEY = createHash("sha256").update("paradoks-sandbox:" + GH).digest("hex").slice(0, 48);
const A = (a = {}) => ({ token: GH, ...a });

function route(state = {}) {
  return ({ method, host, path, search, json, headers }) => {
    if (host === "api.github.com" && path.startsWith("/repos/muslihiddinlive/paradoks-mcp/contents/sandbox/")) return state.rawFail ? J({ message: "Not Found" }, 404) : new Response(`# ${path}\nnomi: paradoks-sandbox agent`);
    if (host === "api.github.com") {
      if (path === "/user") return J({ login: "akajon" });
      if (path === "/repos/akajon/paradoks-sandbox" && method === "GET") return state.noRepo && !state.created ? J({ message: "Not Found" }, 404) : J({ default_branch: "main", size: 1, private: false, id: 5 });
      if (path === "/user/repos" && method === "POST") { state.created = json; return J({ full_name: "akajon/paradoks-sandbox" }, 201); }
      if (path === "/repos/akajon/paradoks-sandbox/actions/workflows/sandbox.yml/dispatches") return state.noWf ? J({ message: "Not Found" }, 404) : (state.dispatched = json, new Response(null, { status: 204 }));
      if (path === "/repos/akajon/paradoks-sandbox/actions/workflows/sandbox.yml/runs") {
        const runs = state.runs ?? [{ id: 77, status: "in_progress", created_at: new Date().toISOString(), display_title: "sandbox linux (60 daqiqa)", html_url: "http://run/77" }];
        return J({ workflow_runs: runs });
      }
      if (path === "/repos/akajon/paradoks-sandbox/actions/runs/77/jobs") return J({ jobs: [{ id: 9, name: "linux", status: "in_progress", steps: [{ name: "Agent va tunnel", status: "in_progress" }] }] });
      if (path === "/repos/akajon/paradoks-sandbox/actions/runs/77/artifacts") return J({ artifacts: state.artifacts ?? [{ name: "sbx-cf-quiet-river-1234", expired: false }] });
      if (path === "/repos/akajon/paradoks-sandbox/check-runs/9/annotations") return J(state.annotations ?? [{ title: "", message: "Node.js 20 is deprecated" }, { title: "SANDBOX_URL", message: `SANDBOX_URL=${URL1}` }]);
      if (path === "/repos/akajon/paradoks-sandbox/actions/jobs/9/logs") return state.logsFail ? new Response("", { status: 404 }) : new Response(state.logs ?? `boshlandi\nSANDBOX_URL=${URL1}\nSANDBOX_READY os=linux\n`);
      if (path === "/repos/akajon/paradoks-sandbox/actions/runs/77/cancel") return J({}, 202);
      if (path.startsWith("/repos/akajon/paradoks-sandbox/git/") || path.startsWith("/repos/akajon/paradoks-sandbox/contents") || path.startsWith("/repos/akajon/paradoks-sandbox/actions/secrets")) return state.git?.({ method, path, json });
    }
    if (host === "api.github.com" && path.startsWith("/repos/muslihiddinlive/paradoks-mcp/contents/sandbox/")) return state.rawFail ? J({ message: "Not Found" }, 404) : new Response(`# ${path}\nnomi: paradoks-sandbox agent`);
    if (host === "quiet-river-1234.trycloudflare.com") {
      state.agentCalls?.push({ path, json, key: headers["x-key"] });
      if (state.agent401) return J({ ok: false, error: "kalit noto'g'ri" }, 401);
      if (state.agentDown) return new Response("<html>1033</html>", { status: 530 });
      return state.agent?.({ path, json }) || J({ ok: true });
    }
  };
}

test("tool'lar: 16 ta, faqat kuzatuvchilar readOnly, token majburiy", async () => {
  fresh();
  const { rpc } = await import("./helpers.mjs");
  const tools = (await rpc("tools/list")).result.tools.filter((t) => t.name.startsWith("sandbox_"));
  assert.equal(tools.length, 16);
  assert.deepEqual(tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name).sort(), ["sandbox_file_get", "sandbox_info", "sandbox_job", "sandbox_screenshot", "sandbox_status"]);
  for (const t of tools) assert.ok(t.inputSchema.required.includes("token"), t.name);
});

test("sandbox_setup: repo yaratadi, fayllarni yuklaydi, kalitni tokendan olib secret qiladi", async () => {
  fresh();
  const pushed = {};
  let secretPut;
  const st = { noRepo: true, git: ({ method, path, json }) => {
    if (method === "GET" && path === "/repos/akajon/paradoks-sandbox/git/ref/heads/main") return J({ object: { sha: "b".repeat(40) } });
    if (method === "GET" && path === `/repos/akajon/paradoks-sandbox/git/commits/${"b".repeat(40)}`) return J({ tree: { sha: "t0" } });
    if (path.endsWith("/git/blobs")) { const id = "blob" + Object.keys(pushed).length; pushed[id] = json.content; return J({ sha: id }, 201); }
    if (path.endsWith("/git/trees")) { pushed.__tree = json.tree; return J({ sha: "nt" }, 201); }
    if (path.endsWith("/git/commits")) return J({ sha: "nc", html_url: "http://c" }, 201);
    if (method === "PATCH") return J({});
    if (path.endsWith("/actions/secrets/public-key")) return J({ key_id: "k", key: Buffer.alloc(32, 7).toString("base64") });
    if (path.endsWith("/actions/secrets/SANDBOX_KEY")) { secretPut = json; return J({}, 201); }
  } };
  const s = stubFetch(route(st));
  try {
    const r = await call("sandbox_setup", A({ visibility: "public" }));
    assert.ok(!r.isError, text(r));
    assert.equal(st.created.name, "paradoks-sandbox"); assert.equal(st.created.private, false);
    const paths = pushed.__tree.map((e) => e.path).sort();
    assert.deepEqual(paths, [".github/workflows/sandbox.yml", "README.md", "agent.py", "android-boot.sh", "start.sh"]);
    assert.equal(pushed.__tree.find((e) => e.path === "start.sh").mode, "100755");
    assert.ok(secretPut.encrypted_value && secretPut.key_id === "k");
    assert.ok(!JSON.stringify(s.log).includes(KEY), "ochiq kalit tarmoqqa ketmadi (faqat shifrlangan)");
    assert.ok(!text(r).includes(KEY) && !text(r).includes(GH));
    assert.match(text(r), /sandbox_start/);
    // manba fayli yo'q bo'lsa aniq xato
    st.rawFail = true;
    assert.ok((await call("sandbox_setup", A())).isError);
  } finally { s.restore(); }
});

test("sandbox_start: kirishlar tekshiriladi, workflow dispatch va run_id", async () => {
  fresh();
  const st = {};
  const s = stubFetch(route(st));
  try {
    for (const bad of [{ os: "macos" }, { os: "linux", resolution: "abc" }]) assert.ok((await call("sandbox_start", A(bad))).isError);
    const r = await call("sandbox_start", A({ os: "linux", ttl_minutes: 9999, idle_minutes: 1 }));
    assert.ok(!r.isError, text(r));
    assert.deepEqual(st.dispatched, { ref: "main", inputs: { os: "linux", ttl_minutes: "300", idle_minutes: "5", resolution: "1280x800" } });
    assert.match(text(r), /"run_id": 77/);
    st.noWf = true;
    const r2 = await call("sandbox_start", A({ os: "windows" }));
    assert.ok(r2.isError && /sandbox_setup/.test(text(r2)));
  } finally { s.restore(); }
});

test("sandbox_status: holatlar (none, queued, booting, ready, stopped)", async () => {
  fresh();
  const st = { runs: [] };
  const s = stubFetch(route(st));
  try {
    assert.match(text(await call("sandbox_status", A())), /"state": "none"/);
    st.runs = [{ id: 77, status: "queued", created_at: "x" }];
    assert.match(text(await call("sandbox_status", A())), /"state": "queued"/);
    st.runs = [{ id: 77, status: "completed", conclusion: "success", created_at: "x" }];
    assert.match(text(await call("sandbox_status", A())), /"state": "stopped"/);
    st.runs = undefined; st.logs = "hali yo'q"; st.annotations = []; st.artifacts = [];
    let t = text(await call("sandbox_status", A()));
    assert.match(t, /"state": "booting"/); assert.match(t, /Agent va tunnel/);
    st.logs = undefined; st.annotations = undefined; st.artifacts = undefined; st.agent = ({ path }) => path === "/info" ? J({ ok: true, os: "linux", screen: { width: 1280, height: 800 }, uptime_s: 12, left_s: 3000 }) : null;
    t = text(await call("sandbox_status", A()));
    assert.match(t, /"state": "ready"/); assert.match(t, /"width": 1280/);
  } finally { s.restore(); }
});

test("boshqaruv: x-key tokendan olinadi, skrinshot RASM sifatida qaytadi, so'rov shakllari", async () => {
  fresh();
  const calls = [];
  const st = { agentCalls: calls, agent: ({ path, json }) => {
    if (path === "/screenshot") return J({ ok: true, mime: "image/jpeg", width: 1280, height: 800, base64: "/9j/AAA=" });
    if (path === "/exec") return J({ ok: true, job_id: "j1", running: false, code: 0, output: "salom\n" });
    if (path === "/install") return J({ ok: true, job_id: "j2", running: true, code: null, output: "yuklandi" });
    if (path === "/launch") return J({ ok: true, pid: 321, running: true, exit_code: null, log_tail: "log" });
    if (path === "/file_get") return J({ ok: true, size: 5, base64: Buffer.from("matn!").toString("base64") });
  } };
  const s = stubFetch(route(st));
  try {
    const shot = await call("sandbox_screenshot", A({ scale: 0.5 }));
    assert.equal(shot.content[0].type, "image"); assert.equal(shot.content[0].mimeType, "image/jpeg"); assert.match(shot.content[1].text, /1280x800/);
    assert.deepEqual(calls.at(-1).json, { scale: 0.5, format: "jpeg" });
    assert.ok(calls.every((c) => c.key === KEY), "hamma so'rovda token'dan olingan kalit");
    assert.ok(!calls.some((c) => JSON.stringify(c).includes(GH)), "token agentga yuborilmadi");
    await call("sandbox_click", A({ x: 10, y: 20, count: 2 })); assert.deepEqual(calls.at(-1).json, { x: 10, y: 20, button: "left", count: 2 });
    await call("sandbox_type", A({ text: "salom" })); assert.deepEqual(calls.at(-1).json, { text: "salom", delay_ms: 20 });
    await call("sandbox_key", A({ keys: "ctrl+l" })); assert.deepEqual(calls.at(-1).json, { keys: "ctrl+l" });
    let r = await call("sandbox_exec", A({ cmd: "echo salom" })); assert.match(text(r), /tugadi, kod=0\nsalom/);
    r = await call("sandbox_install", A({ url: "https://x.example/app.deb", sha256: "ab" })); assert.match(text(r), /ISHLAYAPTI \(job_id=j2/); assert.equal(calls.at(-1).json.sha256, "ab");
    r = await call("sandbox_launch", A({ cmd: "./app" })); assert.match(text(r), /pid=321 ishlayapti/);
    r = await call("sandbox_file_get", A({ path: "/x.txt" })); assert.match(text(r), /matn!/);
    st.agent = () => J({ ok: true, size: 4, base64: "iVBORw0=" });
    r = await call("sandbox_file_get", A({ path: "/x.png" })); assert.equal(r.content[0].type, "image");
  } finally { s.restore(); }
});

test("xatolar: tayyor emas, noto'g'ri kalit, tunnel uzildi (qayta kashf etadi), url tekshiruvi", async () => {
  fresh();
  const st = { logs: "hali yo'q", annotations: [], artifacts: [] };
  const s = stubFetch(route(st));
  try {
    let r = await call("sandbox_click", A({ x: 1, y: 1 }));
    assert.ok(r.isError && /hali tayyor emas/.test(text(r)) && /Agent va tunnel/.test(text(r)));
    st.logs = undefined; st.annotations = undefined; st.artifacts = undefined; st.agent401 = true;
    r = await call("sandbox_click", A({ x: 1, y: 1 }));
    assert.ok(r.isError && /sandbox_setup/.test(text(r)));
    st.agent401 = false; st.agentDown = true;
    r = await call("sandbox_click", A({ x: 1, y: 1 }));
    assert.ok(r.isError && /JSON emas|ulanib/.test(text(r)));
    r = await call("sandbox_click", A({ x: 1, y: 1, tunnel_url: "https://evil.example.com" }));
    assert.ok(r.isError && /trycloudflare/.test(text(r)));
    r = await call("sandbox_click", A({ x: 1, y: 1, tunnel_url: URL1 + ".evil.com" }));
    assert.ok(r.isError);
  } finally { s.restore(); }
});

test("sandbox_stop: agentni o'chiradi va run'ni bekor qiladi", async () => {
  fresh();
  const calls = [];
  const s = stubFetch(route({ agentCalls: calls }));
  try {
    const r = await call("sandbox_stop", A());
    assert.match(text(r), /"agent_shutdown": true/); assert.match(text(r), /"run_cancelled": true/);
    assert.ok(calls.some((c) => c.path === "/shutdown"));
  } finally { s.restore(); }
});

test("gh_release_asset_url: private repo uchun imzolangan havola, tokenni sandbox'ga bermaydi", async () => {
  fresh();
  const s = stubFetch(({ path, headers }) => {
    if (path === "/repos/o/r/releases/latest") return J({ assets: [{ id: 5, name: "app.apk", size: 10, browser_download_url: "https://github.com/o/r/releases/download/v1/app.apk" }] });
    if (path === "/repos/o/r/releases/assets/5") return new Response(null, { status: 302, headers: { location: "https://release-assets.githubusercontent.com/signed?sig=abc" } });
  });
  try {
    const r = await call("gh_release_asset_url", { token: GH, owner: "o", repo: "r" });
    assert.ok(!r.isError, text(r));
    assert.match(text(r), /release-assets\.githubusercontent\.com\/signed\?sig=abc/);
    assert.ok(!text(r).includes(GH));
    assert.ok((await call("gh_release_asset_url", { token: GH, owner: "o", repo: "r", name: "yoq.apk" })).isError);
  } finally { s.restore(); }
});

test("tunnel manzili annotation bo'lmasa job logidan olinadi (zaxira)", async () => {
  fresh();
  const s = stubFetch(route({ annotations: [], artifacts: [], agent: ({ path }) => path === "/info" ? J({ ok: true, os: "linux", screen: { width: 1, height: 1 }, uptime_s: 1, left_s: 1 }) : null }));
  try {
    const r = await call("sandbox_status", A());
    assert.match(text(r), /"state": "ready"/);
  } finally { s.restore(); }
});

test("tunnel manzili artifact nomidan olinadi (sessiya davomida), muddati o'tgan yoki begona nom e'tiborga olinmaydi", async () => {
  fresh();
  const st = { annotations: [], logsFail: true, artifacts: [{ name: "sbx-cf-old-one", expired: true }, { name: "boshqa-nom", expired: false }, { name: "sbx-cf-quiet-river-1234", expired: false }], agent: ({ path }) => path === "/info" ? J({ ok: true, os: "linux", screen: { width: 1, height: 1 }, uptime_s: 1, left_s: 1 }) : null };
  const s = stubFetch(route(st));
  try {
    const r = await call("sandbox_status", A());
    assert.match(text(r), /quiet-river-1234\.trycloudflare\.com/); assert.match(text(r), /"state": "ready"/);
    st.artifacts = [{ name: "sbx-cf-old-one", expired: true }, { name: "sbx-cf-EVIL.example", expired: false }, { name: "sbx-evil-abc", expired: false }];
    fresh();
    assert.match(text(await call("sandbox_status", A())), /"state": "booting"/);
  } finally { s.restore(); }
});

test("zaxira tunnel provayderi (localhost.run) manzili ham taniladi", async () => {
  fresh();
  const calls = [];
  const s = stubFetch((req) => {
    if (req.host === "abc123.lhr.life") { calls.push(req.path); return J({ ok: true, os: "linux", screen: { width: 1, height: 1 }, uptime_s: 1, left_s: 1 }); }
    return route({ annotations: [], artifacts: [{ name: "sbx-lhr-abc123", expired: false }] })(req);
  });
  try {
    const r = await call("sandbox_status", A());
    assert.match(text(r), /abc123\.lhr\.life/); assert.match(text(r), /"state": "ready"/);
    const ok = await call("sandbox_info", A({ tunnel_url: "https://abc123.lhr.life" }));
    assert.ok(!ok.isError, text(ok));
    assert.ok((await call("sandbox_info", A({ tunnel_url: "https://abc123.lhr.life.evil.com" }))).isError);
  } finally { s.restore(); }
});
