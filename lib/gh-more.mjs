// GitHub: qo'shimcha tool'lar (umumiy ko'rinish, diagnostika, himoya, Pages, webhook, xavfsizlik, release fayllari, secret'lar)
import {
  S, N, B, A, P, Txt, enc, c7, first, d10, trunc, nm, rp, cp, b64bytes, tryText, utf8b64,
  gh, must, pages, repoInfo, pool, ask, def, R, RA, W, D,
} from "./gh-core.mjs";
import { repoFiles } from "./gh-read.mjs";
import { sealSecret } from "./gh-secret.mjs";

const ANSI = /\x1b\[[0-9;]*m/g;
const TS = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
const ERR_LINE = /##\[error\]|\berror\b[:\s]|\bFAILED\b|Traceback|npm ERR!|fatal:|Exception|exit code [1-9]/i;
const val = (x) => (x.status === "fulfilled" ? x.value : null);
const body = (x) => (x.status === "fulfilled" && x.value.ok ? x.value.data : null);

// ═════════════ umumiy ko'rinish ═════════════
def("gh_repo_overview", "Repo haqida BITTA javobda hammasi: tavsif, README boshi, fayl tuzilmasi va hajmi, oxirgi commit/PR/issue/release. Yangi reponi tez tushunish uchun. Public repo uchun token shart emas (ba'zi bo'limlar API limitiga bog'liq)", {
  owner: P.owner, repo: P.repo, ref: P.ref,
}, ["owner", "repo"], R, async (a) => {
  const tk = a.token, { o, r, base } = rp(a);
  const [info, readme, commits, pulls, issues, rels, files] = await Promise.allSettled([
    repoInfo(tk, o, r),
    gh(tk, "GET", `${base}/readme${a.ref ? "?ref=" + enc(a.ref) : ""}`),
    gh(tk, "GET", `${base}/commits?per_page=5${a.ref ? "&sha=" + enc(a.ref) : ""}`),
    gh(tk, "GET", `${base}/pulls?state=open&per_page=5`),
    gh(tk, "GET", `${base}/issues?state=open&per_page=10`),
    gh(tk, "GET", `${base}/releases?per_page=1`),
    repoFiles({ ...a, include: undefined, exclude: undefined }, { maxFile: Infinity, skipDefaults: false }),
  ]);
  const out = [];
  const i = val(info);
  out.push(`# ${o}/${r}${i?.description ? ": " + i.description : ""}`);
  if (i) {
    out.push([i.private ? "private" : "public", `branch: ${i.default_branch}`, `★ ${i.stargazers_count}`, `fork: ${i.forks_count}`, i.license?.spdx_id && `litsenziya: ${i.license.spdx_id}`, i.language && `til: ${i.language}`, `yangilangan: ${d10(i.pushed_at)}`, i.archived && "ARXIVLANGAN"].filter(Boolean).join(" | "));
    if (i.topics?.length) out.push("topic: " + i.topics.join(", "));
    if (i.homepage) out.push("sayt: " + i.homepage);
  } else out.push("(repo ma'lumoti olinmadi: " + (info.reason?.message || "xato") + ")");

  const f = val(files);
  if (f) {
    const top = {}, ext = {};
    let bytes = 0;
    for (const e of f.files) {
      bytes += e.size;
      const dir = e.path.includes("/") ? e.path.split("/")[0] + "/" : "(ildiz)";
      top[dir] = (top[dir] || 0) + 1;
      const m = e.path.match(/\.([A-Za-z0-9]+)$/);
      const x = m ? "." + m[1].toLowerCase() : "(kengaytmasiz)";
      ext[x] = (ext[x] || 0) + 1;
    }
    const topS = (obj, n) => Object.entries(obj).sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(", ");
    out.push("", `## Tuzilma (${f.mode}): ${f.files.length} fayl, ~${Math.round(bytes / 1024)} KB`, `Papkalar: ${topS(top, 15)}`, `Kengaytmalar: ${topS(ext, 10)}`);
  }
  const rd = body(readme);
  if (rd) out.push("", `## README (${rd.path})`, trunc(tryText(b64bytes(rd.content)) ?? "(matn emas)", 1500));
  const cm = body(commits);
  if (Array.isArray(cm)) out.push("", "## Oxirgi commitlar", ...cm.map((x) => `- ${c7(x.sha)} ${first(x.commit.message)} (${x.author?.login || x.commit.author?.name}, ${d10(x.commit.author?.date)})`));
  const pr = body(pulls);
  if (Array.isArray(pr)) out.push("", `## Ochiq PR'lar (${pr.length}${pr.length === 5 ? "+" : ""})`, ...pr.map((x) => `- #${x.number} ${x.title} (${x.user?.login})`));
  const is = body(issues);
  if (Array.isArray(is)) {
    const only = is.filter((x) => !x.pull_request);
    out.push("", `## Ochiq issue'lar (${only.length}${is.length === 10 ? "+" : ""})`, ...only.map((x) => `- #${x.number} ${x.title}`));
  }
  const rl = body(rels);
  if (Array.isArray(rl) && rl[0]) out.push("", `## Oxirgi release: ${rl[0].tag_name} (${d10(rl[0].published_at)}) ${rl[0].name || ""}`);
  const missing = [["commitlar", commits], ["PR", pulls], ["issue", issues]].filter(([, x]) => !body(x)).map(([n]) => n);
  if (missing.length) out.push("", `(olinmadi: ${missing.join(", ")}: API limiti yoki ruxsat; token bersangiz to'liq bo'ladi)`);
  return new Txt(out.join("\n"), true);
});

// ═════════════ Actions diagnostika ═════════════
def("gh_diagnose_run", "Yiqilgan Actions run'ni BITTA chaqiruvda tahlil qiladi: run_id bermasangiz oxirgi yiqilganini o'zi topadi, yiqilgan job/qadamlar va log'dagi xato satrlari + log oxiri. Token majburiy (GitHub loglarni faqat token bilan beradi)", {
  owner: P.owner, repo: P.repo, run_id: N("Run ID (ixtiyoriy: bo'sh = oxirgi yiqilgan)"), branch: S("Oxirgi yiqilganni shu branchdan qidirish (ixtiyoriy)"),
  tail_chars: N("Har bir job logining oxirgi nechta belgisi (default 2500)"),
}, ["owner", "repo"], RA, async (a) => {
  const tk = a.token, { base } = rp(a);
  let run;
  if (a.run_id) run = must(await gh(tk, "GET", `${base}/actions/runs/${parseInt(a.run_id)}`), tk);
  else {
    const d = must(await gh(tk, "GET", `${base}/actions/runs?status=failure&per_page=1${a.branch ? "&branch=" + enc(a.branch) : ""}`), tk);
    run = d.workflow_runs[0];
    if (!run) return new Txt("Yiqilgan run topilmadi (oxirgi runlar hammasi muvaffaqiyatli yoki hali yo'q).");
  }
  const jobs = await pages(tk, `${base}/actions/runs/${run.id}/jobs`, { limit: 100, key: "jobs" });
  const bad = jobs.filter((j) => ["failure", "timed_out", "cancelled"].includes(j.conclusion));
  const tail = Math.min(Math.max(parseInt(a.tail_chars) || 2500, 500), 8000);
  const logs = await pool(bad.slice(0, 3), 3, async (j) => {
    const x = await gh(tk, "GET", `${base}/actions/jobs/${j.id}/logs`, undefined, { text: true, nocache: true });
    return String(must(x, tk));
  });
  const out = [`# Run #${run.id} ${run.name || ""}: ${run.status}/${run.conclusion || "-"}`, `branch: ${run.head_branch} | commit: ${c7(run.head_sha)} ${first(run.head_commit?.message)} | event: ${run.event} | urinish: ${run.run_attempt}`, run.html_url];
  if (!bad.length) out.push("", `Yiqilgan job topilmadi (${jobs.length} job: ${jobs.map((j) => `${j.name}=${j.conclusion || j.status}`).join(", ")})`);
  bad.slice(0, 3).forEach((j, idx) => {
    out.push("", `## Job: ${j.name} (${j.conclusion})`);
    const steps = (j.steps || []).filter((s) => s.conclusion === "failure").map((s) => s.name);
    if (steps.length) out.push("Yiqilgan qadam: " + steps.join(", "));
    const lg = logs[idx];
    if (lg && lg.error) { out.push("(log olinmadi: " + lg.error + ")"); return; }
    const lines = String(lg).replace(ANSI, "").split("\n").map((l) => l.replace(TS, ""));
    const errs = [...new Set(lines.filter((l) => ERR_LINE.test(l)).map((l) => trunc(l.trim(), 300)))].slice(0, 15);
    if (errs.length) out.push("Xato satrlari:", ...errs.map((l) => "  " + l));
    out.push("Log oxiri:", lines.join("\n").slice(-tail));
  });
  if (bad.length > 3) out.push("", `(yana ${bad.length - 3} ta yiqilgan job bor, run_id bilan gh_get_run ishlating)`);
  return new Txt(out.join("\n"), true);
});

// ═════════════ branch himoyasi ═════════════
def("gh_get_branch_protection", "Branch himoya qoidalari (review soni, status check'lar, force push va h.k.)", { owner: P.owner, repo: P.repo, branch: S("Branch nomi") }, ["owner", "repo", "branch"], RA, async (a) => {
  const { base } = rp(a);
  const x = await gh(a.token, "GET", `${base}/branches/${cp(a.branch)}/protection`);
  if (x.status === 404 && /not protected/i.test(String(x.data?.message))) return { branch: a.branch, protected: false };
  const d = must(x, a.token);
  return {
    branch: a.branch, protected: true,
    required_reviews: d.required_pull_request_reviews?.required_approving_review_count ?? 0,
    status_checks: d.required_status_checks?.contexts || [], strict_status_checks: d.required_status_checks?.strict,
    enforce_admins: d.enforce_admins?.enabled, allow_force_pushes: d.allow_force_pushes?.enabled, allow_deletions: d.allow_deletions?.enabled,
    linear_history: d.required_linear_history?.enabled, restrictions: d.restrictions ? { users: d.restrictions.users.map((u) => u.login), teams: d.restrictions.teams.map((t) => t.slug) } : null,
  };
});
def("gh_set_branch_protection", "Branch himoyasini o'rnatish yoki olib tashlash (kim push qila olishini o'zgartiradi: tasdiq kerak). remove=true bo'lsa himoya butunlay olinadi", {
  owner: P.owner, repo: P.repo, branch: S("Branch nomi"), remove: B("true = himoyani butunlay olib tashlash"),
  required_reviews: N("Kerakli approve soni (0 = review shart emas)"), dismiss_stale_reviews: B("Yangi commit eski approve'ni bekor qilsin"), require_code_owner_reviews: B("CODEOWNERS approve'i shart"),
  status_checks: A("Majburiy status check nomlari"), strict_status_checks: B("Branch yangi bo'lishi shart"),
  enforce_admins: B("Adminlarga ham qo'llansin"), allow_force_pushes: B("Force push'ga ruxsat"), allow_deletions: B("Branchni o'chirishga ruxsat"), required_linear_history: B("Faqat chiziqli tarix"),
}, ["owner", "repo", "branch"], D, async (a) => {
  const { base } = rp(a);
  ask(a, a.remove ? `'${a.branch}' branchining himoyasi olib tashlanadi` : `'${a.branch}' branchining himoya qoidalari o'zgaradi`);
  const path = `${base}/branches/${cp(a.branch)}/protection`;
  if (a.remove) { must(await gh(a.token, "DELETE", path), a.token); return { branch: a.branch, protected: false }; }
  const rr = parseInt(a.required_reviews) || 0;
  const payload = {
    required_status_checks: a.status_checks?.length ? { strict: !!a.strict_status_checks, contexts: a.status_checks } : null,
    enforce_admins: !!a.enforce_admins,
    required_pull_request_reviews: rr > 0 ? { required_approving_review_count: Math.min(rr, 6), dismiss_stale_reviews: !!a.dismiss_stale_reviews, require_code_owner_reviews: !!a.require_code_owner_reviews } : null,
    restrictions: null,
    allow_force_pushes: !!a.allow_force_pushes, allow_deletions: !!a.allow_deletions, required_linear_history: !!a.required_linear_history,
  };
  must(await gh(a.token, "PUT", path, payload), a.token);
  return { branch: a.branch, protected: true, required_reviews: rr, status_checks: a.status_checks || [], enforce_admins: payload.enforce_admins };
});

// ═════════════ Pages ═════════════
def("gh_pages_info", "GitHub Pages holati (yoqilganmi, manzil, manba branch, oxirgi build)", { owner: P.owner, repo: P.repo }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const x = await gh(a.token, "GET", `${base}/pages`);
  if (x.status === 404) return { enabled: false };
  const d = must(x, a.token);
  const b = await gh(a.token, "GET", `${base}/pages/builds/latest`);
  return {
    enabled: true, url: d.html_url, status: d.status, build_type: d.build_type, source: d.source, custom_domain: d.cname, https_enforced: d.https_enforced,
    latest_build: b.ok ? { status: b.data.status, error: b.data.error?.message, updated: b.data.updated_at } : undefined,
  };
});
def("gh_pages_set", "GitHub Pages ni yoqish, manbasini o'zgartirish yoki o'chirish (saytni internetda e'lon qiladi: tasdiq kerak)", {
  owner: P.owner, repo: P.repo, action: S("enable, update yoki disable"), branch: S("Manba branch (enable/update uchun, default main)"),
  path: S("/ yoki /docs (default /)"), build_type: S("legacy (default) yoki workflow (Actions orqali)"),
}, ["owner", "repo", "action"], D, async (a) => {
  const { base } = rp(a);
  const act = String(a.action || "");
  if (!["enable", "update", "disable"].includes(act)) throw new Error("action: enable, update yoki disable");
  ask(a, act === "disable" ? "Pages sayti o'chiriladi" : "Pages sayti internetda e'lon qilinadi/yangilanadi");
  if (act === "disable") { must(await gh(a.token, "DELETE", `${base}/pages`), a.token); return { pages: "disabled" }; }
  const source = { branch: a.branch || "main", path: a.path === "/docs" ? "/docs" : "/" };
  const payload = a.build_type === "workflow" ? { build_type: "workflow" } : { source };
  if (act === "enable") must(await gh(a.token, "POST", `${base}/pages`, payload), a.token);
  else must(await gh(a.token, "PUT", `${base}/pages`, payload), a.token);
  return { pages: act === "enable" ? "enabled" : "updated", ...payload };
});

// ═════════════ webhook'lar ═════════════
def("gh_list_webhooks", "Repo webhook'lari (manzil, hodisalar, faolligi; secret ko'rsatilmaydi)", { owner: P.owner, repo: P.repo }, ["owner", "repo"], RA, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/hooks`, { limit: 100 })).map((h) => ({ id: h.id, url: h.config?.url, events: h.events, active: h.active, last: h.last_response?.status || null }));
});
def("gh_create_webhook", "Repoga webhook qo'shish (masalan botingiz webhook manziliga)", {
  owner: P.owner, repo: P.repo, url: S("Qabul qiluvchi manzil (https://...)"), events: A("Hodisalar (default [\"push\"])"), secret: S("Imzo uchun secret (ixtiyoriy)"), active: B("Faolmi (default true)"),
}, ["owner", "repo", "url"], W, async (a) => {
  const { base } = rp(a);
  if (!/^https:\/\//i.test(String(a.url))) throw new Error("url https:// bilan boshlanishi kerak");
  const config = { url: a.url, content_type: "json", insecure_ssl: "0" };
  if (a.secret) config.secret = a.secret;
  const d = must(await gh(a.token, "POST", `${base}/hooks`, { name: "web", config, events: a.events?.length ? a.events : ["push"], active: a.active !== false }), a.token);
  return { id: d.id, url: d.config?.url, events: d.events, active: d.active };
});
def("gh_delete_webhook", "Webhook'ni o'chirish (tasdiq kerak)", { owner: P.owner, repo: P.repo, hook_id: N("Webhook ID (gh_list_webhooks dan)") }, ["owner", "repo", "hook_id"], D, async (a) => {
  ask(a, `webhook ${a.hook_id} o'chiriladi`);
  const { base } = rp(a);
  must(await gh(a.token, "DELETE", `${base}/hooks/${parseInt(a.hook_id)}`), a.token);
  return { deleted: parseInt(a.hook_id) };
});

// ═════════════ xavfsizlik ogohlantirishlari ═════════════
def("gh_list_security_alerts", "Xavfsizlik ogohlantirishlari: dependabot (zaif kutubxonalar), code_scanning (kod xatolari) yoki secret_scanning (sizib chiqqan kalitlar; qiymatlari ko'rsatilmaydi)", {
  owner: P.owner, repo: P.repo, kind: S("dependabot, code_scanning yoki secret_scanning"), state: S("open (default), fixed, dismissed ..."), limit: P.limit,
}, ["owner", "repo", "kind"], RA, async (a) => {
  const { base } = rp(a);
  const paths = { dependabot: "dependabot/alerts", code_scanning: "code-scanning/alerts", secret_scanning: "secret-scanning/alerts" };
  const p = paths[a.kind];
  if (!p) throw new Error("kind: dependabot, code_scanning yoki secret_scanning");
  let items;
  try { items = await pages(a.token, `${base}/${p}?state=${enc(a.state || "open")}`, { limit: Math.min(a.limit || 30, 100) }); }
  catch (e) { return { available: false, note: e.message + " (funksiya yoqilmagan yoki tokenda ruxsat yo'q bo'lishi mumkin)" }; }
  const row = {
    dependabot: (x) => ({ number: x.number, severity: x.security_advisory?.severity, package: x.dependency?.package?.name, summary: trunc(x.security_advisory?.summary, 120), state: x.state, url: x.html_url }),
    code_scanning: (x) => ({ number: x.number, rule: x.rule?.id, severity: x.rule?.security_severity_level || x.rule?.severity, file: x.most_recent_instance?.location?.path, line: x.most_recent_instance?.location?.start_line, message: trunc(x.most_recent_instance?.message?.text, 120), state: x.state, url: x.html_url }),
    secret_scanning: (x) => ({ number: x.number, type: x.secret_type_display_name || x.secret_type, state: x.state, created: d10(x.created_at), url: x.html_url }),
  }[a.kind];
  return { count: items.length, alerts: items.map(row) };
});

// ═════════════ release fayllari ═════════════
const MIME = { apk: "application/vnd.android.package-archive", zip: "application/zip", json: "application/json", txt: "text/plain", md: "text/markdown", pdf: "application/pdf", gz: "application/gzip", tgz: "application/gzip", exe: "application/vnd.microsoft.portable-executable", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };
const FROM_HOSTS = ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com", "raw.githubusercontent.com", "codeload.github.com"];
const MAX_UPLOAD = 25 * 1024 * 1024;

async function downloadAllowed(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error("from_url noto'g'ri"); }
  const okHost = (h) => FROM_HOSTS.includes(h);
  if (u.protocol !== "https:" || !okHost(u.hostname)) throw new Error(`from_url faqat shu manzillardan: ${FROM_HOSTS.join(", ")}`);
  const res = await fetch(u, { headers: { "user-agent": "paradoks-mcp" } });
  if (!res.ok) throw new Error(`from_url ${res.status}`);
  if (res.url && !okHost(new URL(res.url).hostname)) throw new Error("from_url ruxsat etilmagan manzilga yo'naltirildi");
  if (Number(res.headers.get("content-length") || 0) > MAX_UPLOAD) throw new Error("Fayl 25 MB dan katta");
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > MAX_UPLOAD) throw new Error("Fayl 25 MB dan katta");
  return buf;
}

def("gh_upload_release_asset", "Release'ga fayl yuklash (APK, zip va h.k.). Fayl mazmuni content (base64 yoki matn, ~4 MB gacha) yoki from_url (faqat github.com manzillaridan, 25 MB gacha) orqali beriladi", {
  owner: P.owner, repo: P.repo, tag: S("Release tag'i (yoki release_id)"), release_id: N("Release ID (tag o'rniga)"), name: S("Faylning release'dagi nomi, masalan app.apk"),
  content: S("Fayl mazmuni"), encoding: S("base64 yoki utf-8 (default utf-8)"), from_url: S("Faylni shu github.com havolasidan ol (content o'rniga)"),
  content_type: S("MIME turi (ixtiyoriy, kengaytmadan aniqlanadi)"), replace: B("Shu nomli fayl bor bo'lsa almashtirish"),
}, ["owner", "repo", "name"], W, async (a) => {
  const tk = a.token, { base, o, r } = rp(a);
  if (!/^[A-Za-z0-9_.\- ()]{1,120}$/.test(String(a.name || ""))) throw new Error("name noto'g'ri (harf, raqam, . _ - bo'lishi mumkin)");
  let relId = a.release_id ? parseInt(a.release_id) : null;
  if (!relId) {
    if (!a.tag) throw new Error("tag yoki release_id bering");
    relId = must(await gh(tk, "GET", `${base}/releases/tags/${enc(a.tag)}`), tk).id;
  }
  let bytes;
  if (a.from_url) bytes = await downloadAllowed(a.from_url);
  else {
    if (a.content === undefined) throw new Error("content yoki from_url bering");
    bytes = a.encoding === "base64" ? b64bytes(a.content) : new TextEncoder().encode(String(a.content));
    if (bytes.length > 4.5 * 1024 * 1024) throw new Error("content 4.5 MB dan katta: from_url ishlating");
  }
  const ext = String(a.name).split(".").pop().toLowerCase();
  const ct = a.content_type || MIME[ext] || "application/octet-stream";
  const up = () => gh(tk, "POST", `/repos/${o}/${r}/releases/${relId}/assets?name=${enc(a.name)}`, bytes, { host: "https://uploads.github.com", contentType: ct });
  let x = await up();
  if (x.status === 422 && a.replace) {
    const assets = await pages(tk, `${base}/releases/${relId}/assets`, { limit: 100 });
    const old = assets.find((s) => s.name === a.name);
    if (old) { must(await gh(tk, "DELETE", `${base}/releases/assets/${old.id}`), tk); x = await up(); }
  }
  const d = must(x, tk);
  return { id: d.id, name: d.name, size: d.size, content_type: d.content_type, download_url: d.browser_download_url };
});

// ═════════════ Actions secret'lari ═════════════
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
async function secretBase(tk, a) {
  const { o, r, base } = rp(a);
  const scope = a.scope || "actions";
  if (!["actions", "dependabot", "codespaces"].includes(scope)) throw new Error("scope: actions, dependabot yoki codespaces");
  if (a.environment) {
    const id = (await repoInfo(tk, o, r)).id;
    return `/repositories/${id}/environments/${enc(a.environment)}/secrets`;
  }
  return `${base}/${scope}/secrets`;
}
def("gh_set_secret", "Actions secret yaratish yoki yangilash. Qiymat serverda libsodium bilan mos usulda SHIFRLANIB GitHub'ga yuboriladi; qayerda ham saqlanmaydi va qaytarilmaydi", {
  owner: P.owner, repo: P.repo, name: S("Secret nomi (masalan BOT_TOKEN; GITHUB_ bilan boshlanmasin)"), value: S("Secret qiymati"),
  scope: S("actions (default), dependabot yoki codespaces"), environment: S("Environment nomi (ixtiyoriy: shu environment secret'i)"),
}, ["owner", "repo", "name", "value"], W, async (a) => {
  const tk = a.token;
  if (!SECRET_NAME.test(String(a.name)) || /^GITHUB_/i.test(a.name)) throw new Error("Secret nomi noto'g'ri (harf/raqam/_ bo'lsin, GITHUB_ bilan boshlanmasin)");
  const sb = await secretBase(tk, a);
  const pk = must(await gh(tk, "GET", `${sb}/public-key`, undefined, { nocache: true }), tk);
  const x = await gh(tk, "PUT", `${sb}/${a.name}`, { encrypted_value: sealSecret(pk.key, a.value), key_id: pk.key_id });
  must(x, tk);
  return { name: a.name, scope: a.environment ? `environment:${a.environment}` : a.scope || "actions", result: x.status === 201 ? "created" : "updated" };
});
def("gh_delete_secret", "Actions secret'ni o'chirish (tasdiq kerak)", { owner: P.owner, repo: P.repo, name: S("Secret nomi"), scope: S("actions (default), dependabot yoki codespaces"), environment: S("Environment nomi (ixtiyoriy)") }, ["owner", "repo", "name"], D, async (a) => {
  ask(a, `${a.name} secret'i o'chiriladi`);
  if (!SECRET_NAME.test(String(a.name))) throw new Error("Secret nomi noto'g'ri");
  const sb = await secretBase(a.token, a);
  must(await gh(a.token, "DELETE", `${sb}/${a.name}`), a.token);
  return { deleted: a.name };
});

// ═════════════ private release fayli uchun vaqtinchalik havola ═════════════
def("gh_release_asset_url", "Release faylining YUKLAB OLISH HAVOLASI. Private repo bo'lsa, qisqa muddatli (taxminan 1-5 daqiqa) imzolangan havola qaytaradi: uni sandbox_install ga bering, shunda sandbox'ga TOKEN BERILMAYDI", {
  owner: P.owner, repo: P.repo, tag: S("Release tag'i yoki 'latest' (default latest)"), name: S("Fayl nomi (bitta fayl bo'lsa ixtiyoriy)"),
}, ["owner", "repo"], RA, async (a) => {
  const tk = a.token, { base } = rp(a);
  const tag = a.tag || "latest";
  const rel = must(await gh(tk, "GET", tag === "latest" ? `${base}/releases/latest` : `${base}/releases/tags/${enc(tag)}`, undefined, { nocache: true }), tk);
  const assets = rel.assets || [];
  const hit = a.name ? assets.find((x) => x.name === a.name) : assets.length === 1 ? assets[0] : null;
  if (!hit) throw new Error(a.name ? `'${a.name}' topilmadi. Mavjud: ${assets.map((x) => x.name).join(", ") || "(fayl yo'q)"}` : `Bir nechta fayl bor, name bering: ${assets.map((x) => x.name).join(", ")}`);
  const x = await gh(tk, "GET", `${base}/releases/assets/${hit.id}`, undefined, { accept: "application/octet-stream", redirect: "manual", nocache: true, text: true });
  if (x.status >= 300 && x.status < 400 && x.loc) return { name: hit.name, size: hit.size, url: x.loc, note: "Qisqa muddatli havola: darhol ishlating" };
  if (!x.ok) must(x, tk);
  return { name: hit.name, size: hit.size, url: hit.browser_download_url };
});
