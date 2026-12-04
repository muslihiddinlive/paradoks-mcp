// Sandbox: GitHub Actions runner'ida (Linux, Android emulyator, Windows) ilovalarni o'rnatish, ishga tushirish va
// ekran orqali boshqarish. Runner ichida agent (sandbox/agent.py) ishlaydi, Cloudflare quick tunnel orqali ulanadi.
// Agent kaliti GitHub tokendan olinadi (sha256), shuning uchun faqat token egasi boshqara oladi.
import "./github.mjs";
import { xdef } from "./extra.mjs";
import { s, n } from "./common.mjs";
import { gh, must, nm, RUN } from "./gh-core.mjs";

const WF = "sandbox.yml";
const DEFAULT_REPO = "paradoks-sandbox";
const DEFAULT_SOURCE = "muslihiddinlive/paradoks-mcp";
const URL_RE = /^https:\/\/[a-z0-9-]+\.(trycloudflare\.com|lhr\.life)$/;
const SUFFIX = { cf: "trycloudflare.com", lhr: "lhr.life" };
const b = (description) => ({ type: "boolean", description });
const tokDesc = "GitHub token (sandbox repo uchun: Contents, Actions, Secrets, Administration ruxsatlari)";
const RO = { tokenDesc: tokDesc, ro: true };
const RW = { tokenDesc: tokDesc, ro: false };
const repoProp = s(`Sandbox repo (default: <sizning-login>/${DEFAULT_REPO})`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sandboxKey(token) {
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("paradoks-sandbox:" + token)));
  return Array.from(buf, (x) => x.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function fp(token) {
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("fp:" + token)));
  return Array.from(buf.slice(0, 6), (x) => x.toString(16).padStart(2, "0")).join("");
}

async function repoOf(a) {
  if (a.repo && String(a.repo).includes("/")) {
    const [ow, rp] = String(a.repo).split("/");
    return { o: nm(ow, "owner"), r: nm(rp, "repo") };
  }
  const me = must(await gh(a.token, "GET", "/user"), a.token).login;
  return { o: me, r: nm(a.repo || DEFAULT_REPO, "repo") };
}

// ───────────── sessiyani topish ─────────────
const sessions = new Map(); // `${tokenFp}|${o}/${r}` -> { url, run_id, os }

async function findRun(a, ctx) {
  const base = `/repos/${ctx.o}/${ctx.r}/actions`;
  if (a.run_id) return must(await gh(a.token, "GET", `${base}/runs/${parseInt(a.run_id)}`, undefined, { nocache: true }), a.token);
  const d = must(await gh(a.token, "GET", `${base}/workflows/${WF}/runs?per_page=5`, undefined, { nocache: true }), a.token);
  return d.workflow_runs.find((x) => x.status !== "completed") || d.workflow_runs[0] || null;
}

// { state: none|queued|booting|stopped, run, step?, url? }
async function discover(a, ctx) {
  const run = await findRun(a, ctx);
  if (!run) return { state: "none" };
  if (run.status === "completed") return { state: "stopped", run };
  if (run.status !== "in_progress") return { state: "queued", run };
  const base = `/repos/${ctx.o}/${ctx.r}/actions`;
  const jobs = must(await gh(a.token, "GET", `${base}/runs/${run.id}/jobs`, undefined, { nocache: true }), a.token).jobs;
  const job = jobs.find((j) => j.status === "in_progress") || jobs[0];
  if (!job) return { state: "queued", run };
  const step = (job.steps || []).find((x) => x.status === "in_progress")?.name;
  // 1) artifact nomi (sessiya davomida DARHOL o'qiladi); 2) annotation (faqat job tugagach); 3) job logi
  let url = null;
  const pick = (txt) => { const all = [...String(txt).matchAll(/SANDBOX_URL=(https:\/\/[a-z0-9-]+\.(?:trycloudflare\.com|lhr\.life))/g)]; return all.length ? all[all.length - 1][1] : null; };
  const ar = await gh(a.token, "GET", `${base}/runs/${run.id}/artifacts?per_page=30`, undefined, { nocache: true });
  if (ar.ok) {
    const hit = (ar.data.artifacts || []).filter((x) => !x.expired && /^sbx-(cf|lhr)-[a-z0-9-]+$/.test(x.name)).pop();
    if (hit) { const m = hit.name.match(/^sbx-(cf|lhr)-(.+)$/); url = `https://${m[2]}.${SUFFIX[m[1]]}`; }
  }
  if (!url) {   // zaxira yo'llar: xato bersa ham asosiy oqimni to'xtatmaydi
    try {
      const an = await gh(a.token, "GET", `/repos/${ctx.o}/${ctx.r}/check-runs/${job.id}/annotations?per_page=50`, undefined, { nocache: true });
      if (an.ok && Array.isArray(an.data)) url = pick(an.data.map((x) => x.message || "").join("\n"));
    } catch { /* e'tiborsiz */ }
  }
  if (!url) {
    try {
      const lg = await gh(a.token, "GET", `${base}/jobs/${job.id}/logs`, undefined, { text: true, nocache: true });
      if (lg.ok) url = pick(lg.data);
    } catch { /* log manzili ochilmasa ham davom etamiz */ }
  }
  return { state: "booting", run, step, url, job: job.name };
}

export function resetSandbox() { sessions.clear(); }

class NetError extends Error {}

async function rawAgent(url, key, path, body) {
  let res;
  try {
    res = await fetch(url + path, { method: "POST", headers: { "x-key": key, "content-type": "application/json" }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(9000) });
  } catch (e) {
    throw new NetError(`agentga ulanib bo'lmadi (${e.name === "TimeoutError" ? "vaqt tugadi" : e.message})`);
  }
  const text = await res.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new NetError(`agent javobi JSON emas (HTTP ${res.status}): tunnel hali tayyor emas yoki sessiya to'xtagan`); }
  if (res.status === 401) throw new Error("Agent kalitni rad etdi: sandbox_setup ni shu token bilan qayta ishga tushiring (kalit tokendan olinadi)");
  if (!j.ok) throw new Error(j.error || `agent xatosi (HTTP ${res.status})`);
  return j;
}

async function agentCall(a, path, body) {
  const key = await sandboxKey(a.token);
  const ctx = a.tunnel_url ? null : await repoOf(a);
  const ck = ctx ? `${await fp(a.token)}|${ctx.o}/${ctx.r}` : null;
  let url = a.tunnel_url ? (URL_RE.test(a.tunnel_url) ? a.tunnel_url : (() => { throw new Error("tunnel_url faqat https://<nom>.trycloudflare.com yoki .lhr.life bo'lishi mumkin"); })()) : sessions.get(ck)?.url;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!url) {
      const d = await discover(a, ctx);
      if (!d.url) throw new Error(`Sandbox hali tayyor emas (holat: ${d.state}${d.step ? `, qadam: ${d.step}` : ""}). Bir ozdan keyin sandbox_status bilan tekshiring${d.state === "none" || d.state === "stopped" ? "; sessiya yo'q: sandbox_start bilan oching" : ""}`);
      url = d.url;
      if (ck) sessions.set(ck, { url, run_id: d.run.id });
    }
    try {
      return await rawAgent(url, key, path, body);
    } catch (e) {
      if (e instanceof NetError && attempt === 0) { if (ck) sessions.delete(ck); if (!a.tunnel_url) { url = null; await sleep(1500); continue; } }
      throw e;
    }
  }
}

const fmtJob = (r) => `${r.running ? `ISHLAYAPTI (job_id=${r.job_id}: sandbox_job bilan natijani oling)` : `tugadi, kod=${r.code}`}\n${r.output || ""}`.trimEnd();

// ═════════════ sozlash va sessiya boshqaruvi ═════════════
xdef("sandbox_setup", "Sandbox'ni BIR MARTA sozlash: GitHub'da sandbox repo yaratadi (yo'q bo'lsa), agent va workflow fayllarini yuklaydi, agent kalitini repo secret sifatida o'rnatadi (kalit tokendan olinadi). Qayta ishga tushirsa yangilaydi", {
  repo: repoProp, visibility: s("public (default: Actions daqiqalari bepul, loglar hammaga ko'rinadi) yoki private (oyiga 2000 bepul daqiqa; Windows 2x)"),
  source: s(`Agent fayllari manbai owner/repo (default ${DEFAULT_SOURCE})`), source_ref: s("Manba branch (default main)"),
}, [], RW, async (a) => {
  const tk = a.token;
  const ctx = await repoOf(a);
  const priv = String(a.visibility || "public") === "private";
  const exist = await gh(tk, "GET", `/repos/${ctx.o}/${ctx.r}`, undefined, { nocache: true });
  let created = false;
  if (exist.status === 404) {
    must(await gh(tk, "POST", "/user/repos", { name: ctx.r, private: priv, auto_init: true, description: "paradoks-mcp sandbox (GitHub Actions runner)" }), tk);
    created = true;
    await sleep(1500);
  } else must(exist, tk);

  const src = a.source || DEFAULT_SOURCE;
  const ref = a.source_ref || "main";
  const [so, sr] = src.split("/");
  const files = [
    { from: "agent.py", path: "agent.py" }, { from: "start.sh", path: "start.sh", executable: true }, { from: "android-boot.sh", path: "android-boot.sh", executable: true },
    { from: "sandbox.yml", path: ".github/workflows/sandbox.yml" }, { from: "README.md", path: "README.md" },
  ];
  const out = [];
  for (const f of files) {
    // keshlanmaydigan GitHub API orqali (raw.githubusercontent.com ~5 daqiqa keshlaydi)
    const x = await gh(tk, "GET", `/repos/${nm(so, "source owner")}/${nm(sr, "source repo")}/contents/sandbox/${f.from}?ref=${encodeURIComponent(ref)}`, undefined, { accept: "application/vnd.github.raw+json", text: true, nocache: true });
    if (!x.ok) throw new Error(`Manba fayli olinmadi: sandbox/${f.from} (${x.status}) ${src}@${ref}`);
    const content = String(x.data);
    if (!content.trim()) throw new Error(`Manba fayli bo'sh: ${f.from}`);
    out.push({ path: f.path, content, executable: f.executable });
  }
  const push = await RUN.get("gh_push_files").run({ token: tk, owner: ctx.o, repo: ctx.r, files: out, message: "paradoks-mcp sandbox: agent va workflow" });
  const key = await sandboxKey(tk);
  await RUN.get("gh_set_secret").run({ token: tk, owner: ctx.o, repo: ctx.r, name: "SANDBOX_KEY", value: key });
  return {
    repo: `${ctx.o}/${ctx.r}`, created, private: priv, commit: push.commit, secret: "SANDBOX_KEY o'rnatildi (tokendan olingan)",
    next: "sandbox_start bilan sessiya oching (os: linux, android yoki windows)",
    note: priv ? "Private repo: oyiga 2000 bepul daqiqa" : "Public repo: Actions daqiqalari bepul, lekin workflow loglari hammaga ko'rinadi: maxfiy narsa yozmang",
  };
});

xdef("sandbox_start", "Yangi sandbox sessiyasini ochish (GitHub Actions runner). Tayyor bo'lishi: Linux ~1 daqiqa, Windows ~2-3, Android emulyator ~3-5. Shu tizimning oldingi sessiyasi to'xtatiladi. Tayyor bo'lganda sandbox_status 'ready' deydi", {
  os: s("linux, android yoki windows"), ttl_minutes: n("Eng ko'pi bilan necha daqiqa (default 60, eng ko'pi 300)"), idle_minutes: n("Harakatsiz necha daqiqadan keyin o'zi to'xtasin (default 20)"),
  resolution: s("Ekran o'lchami faqat linux uchun (default 1280x800)"), repo: repoProp,
}, ["os"], RW, async (a) => {
  const os = String(a.os || "");
  if (!["linux", "android", "windows"].includes(os)) throw new Error("os: linux, android yoki windows");
  const res = a.resolution || "1280x800";
  if (!/^\d{3,4}x\d{3,4}$/.test(res)) throw new Error("resolution noto'g'ri (masalan 1280x800)");
  const ttl = Math.min(Math.max(parseInt(a.ttl_minutes) || 60, 5), 300);
  const idle = Math.min(Math.max(parseInt(a.idle_minutes) || 20, 5), 120);
  const ctx = await repoOf(a);
  const info = must(await gh(a.token, "GET", `/repos/${ctx.o}/${ctx.r}`, undefined, { nocache: true }), a.token);
  const before = Date.now() - 5000;
  let x;
  for (let i = 0; i < 4; i++) {   // yangi yuklangan workflow GitHub'da bir necha soniya kechikib ro'yxatdan o'tadi
    x = await gh(a.token, "POST", `/repos/${ctx.o}/${ctx.r}/actions/workflows/${WF}/dispatches`, { ref: info.default_branch, inputs: { os, ttl_minutes: String(ttl), idle_minutes: String(idle), resolution: res } });
    if (x.status !== 404) break;
    await sleep(i === 3 ? 0 : 3000);
  }
  if (x.status === 404) throw new Error("Sandbox workflow topilmadi: avval sandbox_setup ni ishga tushiring");
  must(x, a.token);
  sessions.delete(`${await fp(a.token)}|${ctx.o}/${ctx.r}`);
  let run = null;
  for (let i = 0; i < 4 && !run; i++) {
    await sleep(1200);
    const d = must(await gh(a.token, "GET", `/repos/${ctx.o}/${ctx.r}/actions/workflows/${WF}/runs?event=workflow_dispatch&per_page=5`, undefined, { nocache: true }), a.token);
    run = d.workflow_runs.find((r) => Date.parse(r.created_at) >= before && (r.display_title || "").includes(os)) || null;
  }
  return { started: true, os, repo: `${ctx.o}/${ctx.r}`, run_id: run?.id || null, ttl_minutes: ttl, idle_minutes: idle, next: "sandbox_status bilan tayyor bo'lishini kuzating" };
});

xdef("sandbox_status", "Sandbox sessiyasi holati: none, queued, booting (qaysi qadam), ready (ekran o'lchami, qolgan vaqt) yoki stopped", { run_id: n("Run ID (ixtiyoriy: bo'sh = oxirgisi)"), repo: repoProp }, [], RO, async (a) => {
  const ctx = await repoOf(a);
  const d = await discover(a, ctx);
  const base = { state: d.state, repo: `${ctx.o}/${ctx.r}`, run_id: d.run?.id, run: d.run?.html_url };
  if (d.state !== "booting") return { ...base, hint: d.state === "none" || d.state === "stopped" ? "sandbox_start bilan yangi sessiya oching" : "runner navbatda; bir ozdan keyin qayta tekshiring" };
  if (!d.url) return { ...base, state: "booting", step: d.step, hint: "runner ishga tushmoqda; tunnel manzili hali yo'q" };
  try {
    const info = await rawAgent(d.url, await sandboxKey(a.token), "/info", {});
    sessions.set(`${await fp(a.token)}|${ctx.o}/${ctx.r}`, { url: d.url, run_id: d.run.id });
    return { ...base, state: "ready", url: d.url, os: info.os, screen: info.screen, uptime_s: info.uptime_s, left_s: info.left_s };
  } catch (e) {
    return { ...base, state: "booting", step: d.step, url: d.url, hint: "tunnel yoki agent hali tayyor emas: " + e.message };
  }
});

xdef("sandbox_stop", "Sessiyani to'xtatish (agentni o'chiradi va run'ni bekor qiladi: Actions daqiqalari sarflanmasin)", { run_id: n("Run ID (ixtiyoriy)"), repo: repoProp }, [], RW, async (a) => {
  const ctx = await repoOf(a);
  let stopped = false;
  try { await agentCall(a, "/shutdown", {}); stopped = true; } catch { /* agent yetib bo'lmasa, run'ni bekor qilamiz */ }
  const run = await findRun(a, ctx);
  let cancelled = false;
  if (run && run.status !== "completed") {
    cancelled = (await gh(a.token, "POST", `/repos/${ctx.o}/${ctx.r}/actions/runs/${run.id}/cancel`)).ok;
  }
  sessions.delete(`${await fp(a.token)}|${ctx.o}/${ctx.r}`);
  return { agent_shutdown: stopped, run_cancelled: cancelled, run_id: run?.id || null };
});

// ═════════════ ekran va boshqaruv ═════════════
const common = { run_id: n("Run ID (ixtiyoriy)"), repo: repoProp, tunnel_url: s("Tunnel manzili (ixtiyoriy: sandbox_status 'ready' da ko'rsatadi)") };

xdef("sandbox_screenshot", "Sandbox ekranining skrinshoti (rasm). Koordinatalar shu rasmdagi piksellar bilan bir xil (scale=1 bo'lsa)", { scale: { type: "number", description: "0.2-1 (default 1)" }, format: s("jpeg (default, kichik) yoki png"), ...common }, [], RO, async (a) => {
  const scale = Math.min(Math.max(Number(a.scale) || 1, 0.2), 1);
  const r = await agentCall(a, "/screenshot", { scale, format: a.format === "png" ? "png" : "jpeg" });
  return { __content: [{ type: "image", data: r.base64, mimeType: r.mime }, { type: "text", text: `skrinshot ${r.width}x${r.height}${scale !== 1 ? ` (masshtab ${scale})` : ""}` }] };
});
xdef("sandbox_click", "Sichqoncha bilan bosish (Android'da tegish). button: left, right, middle; count=2 bo'lsa ikki marta bosish", { x: n("X (piksel)"), y: n("Y (piksel)"), button: s("left (default), right yoki middle"), count: n("Bosishlar soni (default 1)"), ...common }, ["x", "y"], RW, async (a) => {
  await agentCall(a, "/click", { x: a.x, y: a.y, button: a.button || "left", count: a.count || 1 });
  return "bosildi";
});
xdef("sandbox_type", "Matn yozish (fokusdagi maydonga). Android'da faqat ASCII", { text: s("Yoziladigan matn"), delay_ms: n("Belgilar orasidagi kechikish (default 20)"), ...common }, ["text"], RW, async (a) => {
  await agentCall(a, "/type", { text: a.text, delay_ms: a.delay_ms ?? 20 });
  return `yozildi (${String(a.text).length} belgi)`;
});
xdef("sandbox_key", "Tugma yoki kombinatsiya bosish: enter, esc, tab, ctrl+l, alt+f4, super; Android: home, back, recent, enter", { keys: s("Masalan ctrl+shift+t"), ...common }, ["keys"], RW, async (a) => {
  await agentCall(a, "/key", { keys: a.keys });
  return `bosildi: ${a.keys}`;
});
xdef("sandbox_scroll", "Sahifani aylantirish (dy musbat = pastga)", { x: n("X (ixtiyoriy)"), y: n("Y (ixtiyoriy)"), dy: n("Qadamlar soni (default 3; manfiy = tepaga)"), ...common }, [], RW, async (a) => {
  await agentCall(a, "/scroll", { x: a.x, y: a.y, dy: a.dy ?? 3 });
  return "aylantirildi";
});
xdef("sandbox_drag", "Sichqoncha bilan sudrab o'tkazish (Android'da swipe)", { x1: n("Boshlanish X"), y1: n("Boshlanish Y"), x2: n("Tugash X"), y2: n("Tugash Y"), ...common }, ["x1", "y1", "x2", "y2"], RW, async (a) => {
  await agentCall(a, "/drag", { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2 });
  return "sudrab o'tkazildi";
});

xdef("sandbox_exec", "Sandbox'da buyruq bajarish (Linux/Android'da bash, Windows'da bash/cmd). 8 soniyadan uzoq bo'lsa job_id qaytadi: sandbox_job bilan natijani oling. Android'da adb mavjud (adb shell ...)", {
  cmd: s("Buyruq"), wait: n("Necha soniya kutish (default 8, eng ko'pi 9)"), background: b("true = kutmasdan fonda ishga tushirish"), cwd: s("Ishchi papka (ixtiyoriy)"), ...common,
}, ["cmd"], RW, async (a) => fmtJob(await agentCall(a, "/exec", { cmd: a.cmd, wait: a.wait ?? 8, background: !!a.background, cwd: a.cwd })));
xdef("sandbox_job", "Fondagi buyruq/o'rnatish natijasini olish", { job_id: s("Job ID"), wait: n("Kutish soniyalari (0-9)"), ...common }, ["job_id"], RO, async (a) => fmtJob(await agentCall(a, "/job", { job_id: a.job_id, wait: a.wait ?? 0 })));
xdef("sandbox_install", "Ilovani URL'dan yuklab olib o'rnatish: .deb, .AppImage, .apk (adb install), .msi/.exe (Windows, jim rejim), .zip/.tar.* (ochadi va ishga tushiriladigan fayllarni ko'rsatadi). Private release uchun avval gh_release_asset_url dan imzolangan havola oling. Uzoq davom etsa job_id qaytadi", {
  url: s("https:// havola"), kind: s("auto (default), deb, appimage, apk, msi, exe, zip, tar yoki file"), name: s("Saqlanadigan fayl nomi (ixtiyoriy)"),
  sha256: s("Kutilgan SHA-256 (ixtiyoriy, mos kelmasa o'rnatilmaydi)"), args: s("Windows .exe/.msi o'rnatuvchisi argumentlari (default jim rejim)"), wait: n("Kutish soniyalari (default 8)"), ...common,
}, ["url"], RW, async (a) => fmtJob(await agentCall(a, "/install", { url: a.url, kind: a.kind, name: a.name, sha256: a.sha256, args: a.args, wait: a.wait ?? 8 })));
xdef("sandbox_launch", "O'rnatilgan ilovani ishga tushirish (fonda, oynasi ekranda ko'rinadi). Android uchun: cmd='adb shell monkey -p <paket> -c android.intent.category.LAUNCHER 1'. Natijada jarayon holati va log oxiri", {
  cmd: s("Ishga tushirish buyrug'i, masalan ./Telegram/Telegram"), cwd: s("Ishchi papka (ixtiyoriy)"), wait_s: n("Necha soniya kutib holatni tekshirish (default 2, eng ko'pi 6)"), ...common,
}, ["cmd"], RW, async (a) => {
  const r = await agentCall(a, "/launch", { cmd: a.cmd, cwd: a.cwd, wait_s: a.wait_s ?? 2 });
  return `pid=${r.pid} ${r.running ? "ishlayapti" : `to'xtadi (kod ${r.exit_code})`}\n${r.log_tail || ""}`.trimEnd();
});
xdef("sandbox_file_get", "Sandbox'dagi faylni o'qish (3 MB gacha): matn bo'lsa matn, rasm bo'lsa rasm", { path: s("Fayl yo'li"), ...common }, ["path"], RO, async (a) => {
  const r = await agentCall(a, "/file_get", { path: a.path });
  const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50, isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (isPng || isJpg) return { __content: [{ type: "image", data: r.base64, mimeType: isPng ? "image/png" : "image/jpeg" }, { type: "text", text: `${a.path} (${r.size} bytes)` }] };
  try { return `${a.path} (${r.size} bytes)\n-----\n${new TextDecoder("utf-8", { fatal: true }).decode(bytes)}`; } catch { return `${a.path}: binary fayl (${r.size} bytes), base64:\n${r.base64.slice(0, 12000)}`; }
});
xdef("sandbox_info", "Agent ma'lumoti: tizim, ekran o'lchami, qolgan vaqt, papkalar", { ...common }, [], RO, async (a) => agentCall(a, "/info", {}));
