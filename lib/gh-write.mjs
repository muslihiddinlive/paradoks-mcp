// GitHub YOZISH tool'lari. Hammasi token talab qiladi; xavfli amallar confirm:true talab qiladi.
import {
  S, N, B, O, A, P, Txt, enc, c7, nm, rp, cp, cleanPath, ask, utf8b64,
  gh, must, pages, repoInfo, pool, def, W, D,
} from "./gh-core.mjs";

const only = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
const MODE_RE = /^(100644|100755|120000)$/;

// ═════════════ fayllar va commit'lar ═════════════
async function existingSha(tk, base, path, ref) {
  const x = await gh(tk, "GET", `${base}/contents/${cp(path)}${ref ? "?ref=" + enc(ref) : ""}`);
  return x.ok && x.data && !Array.isArray(x.data) ? x.data.sha : undefined;
}
async function putOne(tk, base, path, content, message, branch, encoding) {
  const sha = await existingSha(tk, base, path, branch);
  const body = {
    message: message || `${sha ? "Update" : "Add"} ${path}`,
    content: encoding === "base64" ? String(content).replace(/\s/g, "") : utf8b64(String(content)),
  };
  if (branch) body.branch = branch;
  if (sha) body.sha = sha;
  const d = must(await gh(tk, "PUT", `${base}/contents/${cp(path)}`, body), tk);
  return { path, action: sha ? "updated" : "created", commit: d.commit?.sha, url: d.content?.html_url };
}
// tree entry'lardan bitta commit yasab, branch'ni ko'chirish
async function commitEntries(tk, base, branch, baseSha, message, entries, opt = {}) {
  const bc = must(await gh(tk, "GET", `${base}/git/commits/${baseSha}`), tk);
  const tree = must(await gh(tk, "POST", `${base}/git/trees`, { base_tree: bc.tree.sha, tree: entries }), tk);
  const body = { message, tree: tree.sha, parents: [baseSha] };
  if (opt.author_name && opt.author_email) body.author = { name: opt.author_name, email: opt.author_email };
  const c = must(await gh(tk, "POST", `${base}/git/commits`, body), tk);
  must(await gh(tk, "PATCH", `${base}/git/refs/heads/${cp(branch)}`, { sha: c.sha, force: !!opt.force }), tk);
  return c;
}
async function headSha(tk, base, branch) {
  return must(await gh(tk, "GET", `${base}/git/ref/heads/${cp(branch)}`), tk).object.sha;
}

def("gh_put_file", "Bitta faylni yaratish yoki yangilash (commit qiladi). Mavjud bo'lsa sha ni o'zi topadi. Binary uchun encoding='base64'", {
  owner: P.owner, repo: P.repo, path: P.path, content: S("Fayl mazmuni"), message: P.message, branch: P.branch,
  encoding: S("utf-8 (default) yoki base64 (rasm va boshqa binary fayllar uchun)"),
}, ["owner", "repo", "path", "content"], W, async (a) => {
  const { base } = rp(a);
  return putOne(a.token, base, a.path, a.content, a.message, a.branch, a.encoding);
});

def("gh_push_files",
  "Bir nechta faylni BITTA commit bilan yuborish: yaratish/yangilash (matn yoki base64 binary), fayllarni o'chirish (deletes), kerak bo'lsa yangi branch ochib (from_branch). Bo'sh repoda ham ishlaydi",
  {
    owner: P.owner, repo: P.repo, message: P.message, branch: P.branch,
    from_branch: S("Agar branch yo'q bo'lsa, shu branchdan yaratiladi (default: default branch)"),
    files: A("Yoziladigan fayllar", {
      type: "object",
      properties: {
        path: S("Yo'l"), content: S("Mazmuni"), encoding: S("utf-8 (default) yoki base64"),
        executable: B("true = bajariladigan fayl (100755)"), mode: S("Fayl rejimi: 100644, 100755 yoki 120000"),
      },
      required: ["path", "content"],
    }),
    deletes: A("O'chiriladigan fayl yo'llari (bitta commit ichida)"),
    force: B("true = force push (xavfli, default false)"),
    author_name: S("Commit muallifi ismi (ixtiyoriy)"), author_email: S("Commit muallifi emaili (ixtiyoriy)"),
  }, ["owner", "repo"], W, async (a) => {
    const tk = a.token, { o, r, base } = rp(a);
    const files = Array.isArray(a.files) ? a.files : [];
    const dels = Array.isArray(a.deletes) ? a.deletes : [];
    if (!files.length && !dels.length) throw new Error("files yoki deletes bo'sh");
    if (a.force) throw new Error("force=true bu toolda o'chirilgan: xavfsizlik uchun gh_api bilan, confirm bilan bajaring");
    const msg = a.message || `Update ${files.length + dels.length} file(s)`;
    const info = await repoInfo(tk, o, r);
    const branch = a.branch || info.default_branch;
    const ref = await gh(tk, "GET", `${base}/git/ref/heads/${cp(branch)}`);
    if (ref.status === 409) {
      if (dels.length) throw new Error("Bo'sh repoda deletes ishlamaydi");
      const done = [];
      for (const f of files) done.push(await putOne(tk, base, f.path, f.content, msg, a.branch, f.encoding));
      return { mode: "sequential (bo'sh repo)", files: done };
    }
    let baseSha, createdBranch = false;
    if (ref.ok) baseSha = ref.data.object.sha;
    else if (ref.status === 404) {
      const from = a.from_branch || info.default_branch;
      baseSha = await headSha(tk, base, from);
      must(await gh(tk, "POST", `${base}/git/refs`, { ref: `refs/heads/${branch}`, sha: baseSha }), tk);
      createdBranch = true;
    } else must(ref, tk);

    const ents = await pool(files, 5, async (f) => {
      const b64 = f.encoding === "base64";
      const blob = must(await gh(tk, "POST", `${base}/git/blobs`, { content: b64 ? String(f.content).replace(/\s/g, "") : String(f.content), encoding: b64 ? "base64" : "utf-8" }), tk);
      const mode = f.executable ? "100755" : f.mode || "100644";
      if (!MODE_RE.test(mode)) throw new Error(`mode noto'g'ri: ${mode}`);
      return { path: cleanPath(f.path), mode, type: "blob", sha: blob.sha };
    });
    for (const e of ents) if (e.error) throw new Error("Blob yaratishda xato: " + e.error);
    for (const p of dels) ents.push({ path: cleanPath(p), mode: "100644", type: "blob", sha: null });
    const c = await commitEntries(tk, base, branch, baseSha, msg, ents, a);
    return { mode: "single-commit", branch, created_branch: createdBranch, commit: c.sha, url: c.html_url, changed: files.map((f) => cleanPath(f.path)), deleted: dels.map(cleanPath) };
  });

def("gh_move_files", "Fayl yoki papkani ko'chirish/nomini o'zgartirish (bitta commit, tarix saqlanadi). Papka ham ishlaydi", {
  owner: P.owner, repo: P.repo, branch: P.branch, message: P.message,
  moves: A("Ko'chirishlar", { type: "object", properties: { from: S("Eski yo'l (fayl yoki papka)"), to: S("Yangi yo'l") }, required: ["from", "to"] }),
}, ["owner", "repo", "moves"], W, async (a) => {
  const tk = a.token, { o, r, base } = rp(a);
  const moves = Array.isArray(a.moves) ? a.moves : [];
  if (!moves.length) throw new Error("moves bo'sh");
  const branch = a.branch || (await repoInfo(tk, o, r)).default_branch;
  const sha = await headSha(tk, base, branch);
  const bc = must(await gh(tk, "GET", `${base}/git/commits/${sha}`), tk);
  const tr = must(await gh(tk, "GET", `${base}/git/trees/${bc.tree.sha}?recursive=1`), tk);
  if (tr.truncated) throw new Error("Repo daraxti juda katta, ko'chirib bo'lmadi");
  const entries = [], report = [];
  for (const m of moves) {
    const from = cleanPath(m.from), to = cleanPath(m.to);
    const hit = tr.tree.filter((e) => e.type === "blob" && (e.path === from || e.path.startsWith(from + "/")));
    if (!hit.length) throw new Error(`Topilmadi: ${from}`);
    for (const e of hit) {
      const np = e.path === from ? to : to + e.path.slice(from.length);
      entries.push({ path: np, mode: e.mode, type: "blob", sha: e.sha });
      entries.push({ path: e.path, mode: e.mode, type: "blob", sha: null });
    }
    report.push(`${from} → ${to} (${hit.length} fayl)`);
  }
  const c = await commitEntries(tk, base, branch, sha, a.message || `Move ${moves.length} path(s)`, entries);
  return { branch, commit: c.sha, moved: report };
});

def("gh_delete_file", "Faylni o'chirish (commit qiladi, tasdiq kerak)", { owner: P.owner, repo: P.repo, path: P.path, message: P.message, branch: P.branch }, ["owner", "repo", "path"], D, async (a) => {
  ask(a, `${a.path} fayli o'chiriladi`);
  const { base } = rp(a);
  const sha = await existingSha(a.token, base, a.path, a.branch);
  if (!sha) throw new Error("Fayl topilmadi");
  const body = { message: a.message || `Delete ${a.path}`, sha };
  if (a.branch) body.branch = a.branch;
  const d = must(await gh(a.token, "DELETE", `${base}/contents/${cp(a.path)}`, body), a.token);
  return { deleted: a.path, commit: d.commit?.sha };
});

// ═════════════ branch va tag ═════════════
async function shaOf(tk, o, r, from) {
  if (/^[0-9a-f]{40}$/i.test(from)) return from.toLowerCase();
  const x = await gh(tk, "GET", `/repos/${o}/${r}/commits/${enc(from)}`, undefined, { accept: "application/vnd.github.sha", text: true });
  if (!x.ok) must(x, tk);
  return String(x.data).trim();
}
def("gh_create_branch", "Yangi branch ochish (from: branch, tag yoki SHA; default: default branch)", { owner: P.owner, repo: P.repo, name: S("Yangi branch nomi"), from: S("Qaysi joydan (ixtiyoriy)") }, ["owner", "repo", "name"], W, async (a) => {
  const { o, r, base } = rp(a);
  const from = a.from || (await repoInfo(a.token, o, r)).default_branch;
  const sha = await shaOf(a.token, o, r, from);
  const d = must(await gh(a.token, "POST", `${base}/git/refs`, { ref: `refs/heads/${a.name}`, sha }), a.token);
  return { branch: a.name, from, sha: c7(sha), ref: d.ref };
});
def("gh_delete_branch", "Branch'ni o'chirish (tasdiq kerak)", { owner: P.owner, repo: P.repo, name: S("Branch nomi") }, ["owner", "repo", "name"], D, async (a) => {
  ask(a, `'${a.name}' branch'i o'chiriladi`);
  const { base } = rp(a);
  must(await gh(a.token, "DELETE", `${base}/git/refs/heads/${cp(a.name)}`), a.token);
  return { deleted: a.name };
});
def("gh_create_tag", "Tag yaratish (yengil tag)", { owner: P.owner, repo: P.repo, tag: S("Tag nomi, masalan v1.0.0"), from: S("Branch/tag/SHA (default: default branch)") }, ["owner", "repo", "tag"], W, async (a) => {
  const { o, r, base } = rp(a);
  const from = a.from || (await repoInfo(a.token, o, r)).default_branch;
  const sha = await shaOf(a.token, o, r, from);
  must(await gh(a.token, "POST", `${base}/git/refs`, { ref: `refs/tags/${a.tag}`, sha }), a.token);
  return { tag: a.tag, sha: c7(sha) };
});
def("gh_merge_branches", "Bir branch'ni boshqasiga to'g'ridan-to'g'ri merge qilish (head → base)", { owner: P.owner, repo: P.repo, base: S("Qaysi branchga"), head: S("Qaysi branchdan"), message: P.message }, ["owner", "repo", "base", "head"], W, async (a) => {
  const { base } = rp(a);
  const x = await gh(a.token, "POST", `${base}/merges`, only({ base: a.base, head: a.head, commit_message: a.message }));
  if (x.status === 204) return { result: "Allaqachon yangilangan (merge kerak emas)" };
  const d = must(x, a.token);
  return { merged: true, commit: d.sha, url: d.html_url };
});

// ═════════════ repo boshqaruvi ═════════════
def("gh_create_repo", "Yangi repo yaratish (shaxsiy yoki tashkilotda; yoki template'dan)", {
  name: S("Repo nomi"), description: S("Tavsif"), private: B("Private bo'lsinmi (default false)"), org: S("Tashkilot (bo'sh = shaxsiy)"),
  auto_init: B("README bilan boshlash (default true)"), gitignore_template: S("Masalan Python, Node"), license_template: S("Masalan mit, apache-2.0"), homepage: S("Sayt manzili"),
  template: S("Template repo: owner/repo (berilsa, shundan nusxa olinadi)"), include_all_branches: B("Template'ning hamma branchlari (template bilan)"),
}, ["name"], W, async (a) => {
  let d;
  if (a.template) {
    const [to, tr] = String(a.template).split("/");
    d = must(await gh(a.token, "POST", `/repos/${nm(to, "template owner")}/${nm(tr, "template repo")}/generate`, only({ owner: a.org, name: a.name, description: a.description, private: !!a.private, include_all_branches: !!a.include_all_branches })), a.token);
  } else {
    const path = a.org ? `/orgs/${nm(a.org, "org")}/repos` : "/user/repos";
    d = must(await gh(a.token, "POST", path, only({ name: a.name, description: a.description, private: !!a.private, auto_init: a.auto_init !== false, gitignore_template: a.gitignore_template, license_template: a.license_template, homepage: a.homepage })), a.token);
  }
  return { full_name: d.full_name, url: d.html_url, default_branch: d.default_branch, clone_url: d.clone_url, private: d.private };
});
def("gh_fork_repo", "Reponi fork qilish (o'z akkauntingizga yoki tashkilotga)", { owner: P.owner, repo: P.repo, organization: S("Tashkilotga fork (ixtiyoriy)"), name: S("Fork uchun yangi nom (ixtiyoriy)"), default_branch_only: B("Faqat default branch") }, ["owner", "repo"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "POST", `${base}/forks`, only({ organization: a.organization, name: a.name, default_branch_only: a.default_branch_only })), a.token);
  return { full_name: d.full_name, url: d.html_url, note: "Fork bir necha soniyada tayyor bo'ladi" };
});
def("gh_update_repo", "Repo sozlamalarini o'zgartirish (tavsif, homepage, default branch, private/public, archive, nomi, merge sozlamalari). Public qilish, arxivlash va nom o'zgartirish tasdiq talab qiladi", {
  owner: P.owner, repo: P.repo, name: S("Yangi nom"), description: S("Tavsif"), homepage: S("Sayt"), private: B("true=private, false=public"), default_branch: S("Default branch"),
  archived: B("Arxivlash"), has_issues: B("Issues yoqish/o'chirish"), has_wiki: B("Wiki"), has_projects: B("Projects"), delete_branch_on_merge: B("Merge'dan keyin branchni o'chirish"),
  allow_squash_merge: B("Squash merge"), allow_merge_commit: B("Merge commit"), allow_rebase_merge: B("Rebase merge"),
}, ["owner", "repo"], D, async (a) => {
  const { base } = rp(a);
  if (a.private === false) ask(a, "repo PUBLIC qilinadi (hamma kodni ko'ra oladi)");
  if (a.archived === true) ask(a, "repo arxivlanadi (faqat o'qish rejimi)");
  if (a.name) ask(a, "repo nomi o'zgaradi (eski havolalar buzilishi mumkin)");
  const body = only({
    name: a.name, description: a.description, homepage: a.homepage, private: a.private, default_branch: a.default_branch, archived: a.archived, has_issues: a.has_issues,
    has_wiki: a.has_wiki, has_projects: a.has_projects, delete_branch_on_merge: a.delete_branch_on_merge, allow_squash_merge: a.allow_squash_merge, allow_merge_commit: a.allow_merge_commit, allow_rebase_merge: a.allow_rebase_merge,
  });
  if (!Object.keys(body).length) throw new Error("O'zgartiriladigan maydon berilmadi");
  const d = must(await gh(a.token, "PATCH", base, body), a.token);
  return { full_name: d.full_name, private: d.private, archived: d.archived, default_branch: d.default_branch, description: d.description, url: d.html_url };
});
def("gh_set_topics", "Repo topic'larini to'liq almashtirish", { owner: P.owner, repo: P.repo, topics: A("Topic'lar (kichik harf, defis bilan)") }, ["owner", "repo", "topics"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "PUT", `${base}/topics`, { names: (a.topics || []).map((t) => String(t).toLowerCase()) }), a.token);
  return { topics: d.names };
});
def("gh_delete_repo", "Reponi BUTUNLAY o'chirish (qaytarib bo'lmaydi). confirm:true va confirm_name (repo nomi) kerak; tokenda delete_repo ruxsati bo'lishi shart", {
  owner: P.owner, repo: P.repo, confirm_name: S("Repo nomini aynan yozing (xavfsizlik uchun)"),
}, ["owner", "repo", "confirm_name"], D, async (a) => {
  const { o, r, base } = rp(a);
  ask(a, `${o}/${r} repo BUTUNLAY o'chiriladi`);
  if (a.confirm_name !== r) throw new Error(`confirm_name repo nomiga teng emas ("${r}" bo'lishi kerak)`);
  must(await gh(a.token, "DELETE", base), a.token);
  return { deleted: `${o}/${r}` };
});
def("gh_star", "Repoga yulduzcha qo'yish yoki olib tashlash", { owner: P.owner, repo: P.repo, star: B("true = qo'yish (default), false = olib tashlash") }, ["owner", "repo"], W, async (a) => {
  const { o, r } = rp(a);
  const on = a.star !== false;
  must(await gh(a.token, on ? "PUT" : "DELETE", `/user/starred/${o}/${r}`), a.token);
  return { repo: `${o}/${r}`, starred: on };
});
def("gh_add_collaborator", "Repoga hamkor taklif qilish (kirish huquqi beradi: tasdiq kerak)", { owner: P.owner, repo: P.repo, username: S("GitHub login"), permission: S("pull, triage, push, maintain yoki admin (default push)") }, ["owner", "repo", "username"], D, async (a) => {
  ask(a, `${a.username} ga repoga kirish huquqi beriladi`);
  const { base } = rp(a);
  const x = await gh(a.token, "PUT", `${base}/collaborators/${nm(a.username, "username")}`, { permission: a.permission || "push" });
  must(x, a.token);
  return { invited: a.username, permission: a.permission || "push", status: x.status === 204 ? "allaqachon hamkor" : "taklif yuborildi" };
});
def("gh_remove_collaborator", "Hamkorni repodan olib tashlash (tasdiq kerak)", { owner: P.owner, repo: P.repo, username: S("GitHub login") }, ["owner", "repo", "username"], D, async (a) => {
  ask(a, `${a.username} repodan olib tashlanadi`);
  const { base } = rp(a);
  must(await gh(a.token, "DELETE", `${base}/collaborators/${nm(a.username, "username")}`), a.token);
  return { removed: a.username };
});

// ═════════════ issue va PR ═════════════
def("gh_create_issue", "Yangi issue ochish", { owner: P.owner, repo: P.repo, title: S("Sarlavha"), body: S("Matn"), labels: A("Label'lar"), assignees: A("Tayinlanadigan loginlar"), milestone: N("Milestone raqami") }, ["owner", "repo", "title"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "POST", `${base}/issues`, only({ title: a.title, body: a.body, labels: a.labels, assignees: a.assignees, milestone: a.milestone })), a.token);
  return { number: d.number, url: d.html_url };
});
def("gh_update_issue", "Issue yoki PR ni tahrirlash: sarlavha, matn, yopish/ochish, label'lar (almashtiradi), assignee", {
  owner: P.owner, repo: P.repo, number: P.number, title: S("Yangi sarlavha"), body: S("Yangi matn"), state: S("open yoki closed"),
  state_reason: S("completed, not_planned yoki reopened"), labels: A("Label'lar (to'liq almashtiriladi)"), assignees: A("Assignee'lar (to'liq almashtiriladi)"),
}, ["owner", "repo", "number"], W, async (a) => {
  const { base } = rp(a);
  const body = only({ title: a.title, body: a.body, state: a.state, state_reason: a.state_reason, labels: a.labels, assignees: a.assignees });
  if (!Object.keys(body).length) throw new Error("O'zgartiriladigan maydon berilmadi");
  const d = must(await gh(a.token, "PATCH", `${base}/issues/${parseInt(a.number)}`, body), a.token);
  return { number: d.number, state: d.state, title: d.title, url: d.html_url };
});
def("gh_comment", "Issue yoki PR ga izoh yozish", { owner: P.owner, repo: P.repo, number: P.number, body: S("Izoh matni") }, ["owner", "repo", "number", "body"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "POST", `${base}/issues/${parseInt(a.number)}/comments`, { body: a.body }), a.token);
  return { id: d.id, url: d.html_url };
});
def("gh_add_labels", "Issue/PR ga label'lar qo'shish", { owner: P.owner, repo: P.repo, number: P.number, labels: A("Label'lar") }, ["owner", "repo", "number", "labels"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "POST", `${base}/issues/${parseInt(a.number)}/labels`, { labels: a.labels }), a.token);
  return { labels: d.map((x) => x.name) };
});
def("gh_create_label", "Repoda yangi label yaratish", { owner: P.owner, repo: P.repo, name: S("Label nomi"), color: S("Rang HEX (masalan 1d76db)"), description: S("Tavsif") }, ["owner", "repo", "name"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "POST", `${base}/labels`, only({ name: a.name, color: a.color ? String(a.color).replace(/^#/, "") : undefined, description: a.description })), a.token);
  return { name: d.name, color: d.color };
});
def("gh_create_pull", "Pull request ochish", {
  owner: P.owner, repo: P.repo, title: S("Sarlavha"), head: S("Qaysi branchdan (boshqa fork bo'lsa user:branch)"), base: S("Qaysi branchga (default: default branch)"),
  body: S("Tavsif"), draft: B("Draft PR"), maintainer_can_modify: B("Maintainer tahrirlashi mumkinmi"),
}, ["owner", "repo", "title", "head"], W, async (a) => {
  const { o, r, base } = rp(a);
  const target = a.base || (await repoInfo(a.token, o, r)).default_branch;
  const d = must(await gh(a.token, "POST", `${base}/pulls`, only({ title: a.title, head: a.head, base: target, body: a.body, draft: a.draft, maintainer_can_modify: a.maintainer_can_modify })), a.token);
  return { number: d.number, url: d.html_url, head: d.head.ref, base: d.base.ref, draft: d.draft };
});
def("gh_review_pull", "PR ga review yozish: APPROVE, REQUEST_CHANGES yoki COMMENT (fayl satrlariga izohlar bilan)", {
  owner: P.owner, repo: P.repo, number: P.number, event: S("APPROVE, REQUEST_CHANGES yoki COMMENT"), body: S("Review matni"),
  comments: A("Satr izohlari", { type: "object", properties: { path: S("Fayl"), line: N("Satr raqami"), body: S("Izoh") }, required: ["path", "line", "body"] }),
}, ["owner", "repo", "number", "event"], W, async (a) => {
  const { base } = rp(a);
  const ev = String(a.event || "").toUpperCase();
  if (!["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(ev)) throw new Error("event: APPROVE, REQUEST_CHANGES yoki COMMENT");
  const d = must(await gh(a.token, "POST", `${base}/pulls/${parseInt(a.number)}/reviews`, only({ event: ev, body: a.body, comments: a.comments })), a.token);
  return { id: d.id, state: d.state, url: d.html_url };
});
def("gh_request_reviewers", "PR ga reviewer tayinlash", { owner: P.owner, repo: P.repo, number: P.number, reviewers: A("Foydalanuvchi loginlari"), team_reviewers: A("Jamoa slug'lari") }, ["owner", "repo", "number"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "POST", `${base}/pulls/${parseInt(a.number)}/requested_reviewers`, only({ reviewers: a.reviewers, team_reviewers: a.team_reviewers })), a.token);
  return { number: d.number, requested: (d.requested_reviewers || []).map((u) => u.login) };
});
def("gh_merge_pull", "PR ni merge qilish (tasdiq kerak)", {
  owner: P.owner, repo: P.repo, number: P.number, merge_method: S("merge, squash yoki rebase (default merge)"), commit_title: S("Commit sarlavhasi"), commit_message: S("Commit matni"), sha: S("Kutilayotgan head SHA (ixtiyoriy, xavfsizlik uchun)"),
}, ["owner", "repo", "number"], D, async (a) => {
  ask(a, `PR #${a.number} merge qilinadi`);
  const { base } = rp(a);
  const m = a.merge_method || "merge";
  if (!["merge", "squash", "rebase"].includes(m)) throw new Error("merge_method: merge, squash yoki rebase");
  const d = must(await gh(a.token, "PUT", `${base}/pulls/${parseInt(a.number)}/merge`, only({ merge_method: m, commit_title: a.commit_title, commit_message: a.commit_message, sha: a.sha })), a.token);
  return { merged: d.merged, sha: d.sha, message: d.message };
});

// ═════════════ release ═════════════
def("gh_create_release", "Release yaratish (tag bo'lmasa target_commitish dan yaratiladi). Izohni avtomatik generatsiya qilish mumkin", {
  owner: P.owner, repo: P.repo, tag_name: S("Tag, masalan v1.2.0"), target_commitish: S("Qaysi branch/SHA dan (default: default branch)"), name: S("Release nomi"), body: S("Izoh (matn)"),
  draft: B("Qoralama"), prerelease: B("Pre-release"), generate_release_notes: B("GitHub izohni o'zi yozsin"),
}, ["owner", "repo", "tag_name"], W, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "POST", `${base}/releases`, only({ tag_name: a.tag_name, target_commitish: a.target_commitish, name: a.name, body: a.body, draft: a.draft, prerelease: a.prerelease, generate_release_notes: a.generate_release_notes })), a.token);
  return { id: d.id, tag: d.tag_name, url: d.html_url, draft: d.draft };
});
def("gh_delete_release", "Release'ni o'chirish (tasdiq kerak; tag o'chmaydi)", { owner: P.owner, repo: P.repo, tag: S("Tag nomi"), id: N("Release ID (tag o'rniga)") }, ["owner", "repo"], D, async (a) => {
  ask(a, `release ${a.tag || a.id} o'chiriladi`);
  const { base } = rp(a);
  let id = a.id ? parseInt(a.id) : null;
  if (!id) {
    if (!a.tag) throw new Error("tag yoki id bering");
    id = must(await gh(a.token, "GET", `${base}/releases/tags/${enc(a.tag)}`), a.token).id;
  }
  must(await gh(a.token, "DELETE", `${base}/releases/${id}`), a.token);
  return { deleted_release: id };
});

// ═════════════ Actions ═════════════
def("gh_dispatch_workflow", "Workflow'ni qo'lda ishga tushirish (workflow_dispatch). Workflow faylida 'on: workflow_dispatch' bo'lishi kerak", {
  owner: P.owner, repo: P.repo, workflow_id: S("Workflow ID yoki fayl nomi (build.yml)"), ref: S("Branch yoki tag (default: default branch)"), inputs: O("Workflow kirishlari (ixtiyoriy)"),
}, ["owner", "repo", "workflow_id"], W, async (a) => {
  const { o, r, base } = rp(a);
  const ref = a.ref || (await repoInfo(a.token, o, r)).default_branch;
  must(await gh(a.token, "POST", `${base}/actions/workflows/${enc(a.workflow_id)}/dispatches`, only({ ref, inputs: a.inputs })), a.token);
  return { dispatched: a.workflow_id, ref, note: "Natijani gh_list_runs bilan ko'ring" };
});
def("gh_rerun_run", "Run'ni qayta ishga tushirish (failed_only=true: faqat yiqilgan job'lar)", { owner: P.owner, repo: P.repo, run_id: N("Run ID"), failed_only: B("Faqat yiqilganlar") }, ["owner", "repo", "run_id"], W, async (a) => {
  const { base } = rp(a);
  must(await gh(a.token, "POST", `${base}/actions/runs/${parseInt(a.run_id)}/${a.failed_only ? "rerun-failed-jobs" : "rerun"}`), a.token);
  return { rerun: parseInt(a.run_id), failed_only: !!a.failed_only };
});
def("gh_cancel_run", "Ishlayotgan run'ni to'xtatish", { owner: P.owner, repo: P.repo, run_id: N("Run ID") }, ["owner", "repo", "run_id"], W, async (a) => {
  const { base } = rp(a);
  must(await gh(a.token, "POST", `${base}/actions/runs/${parseInt(a.run_id)}/cancel`), a.token);
  return { cancelled: parseInt(a.run_id) };
});
def("gh_set_variable", "Actions variable (maxfiy emas) yaratish yoki yangilash. Maxfiy secret'lar uchun gh_api ishlating (shifrlash kerak)", { owner: P.owner, repo: P.repo, name: S("Variable nomi"), value: S("Qiymati") }, ["owner", "repo", "name", "value"], W, async (a) => {
  const { base } = rp(a);
  const name = nm(a.name, "name");
  const up = await gh(a.token, "PATCH", `${base}/actions/variables/${name}`, { name, value: String(a.value) });
  if (up.ok) return { name, action: "updated" };
  if (up.status !== 404) must(up, a.token);
  must(await gh(a.token, "POST", `${base}/actions/variables`, { name, value: String(a.value) }), a.token);
  return { name, action: "created" };
});

// ═════════════ gist ═════════════
def("gh_create_gist", "Gist yaratish", { description: S("Tavsif"), public: B("Public bo'lsinmi (default false = secret)"), files: O("Fayllar: {\"nom.txt\": \"mazmun\", ...}") }, ["files"], W, async (a) => {
  const files = Object.fromEntries(Object.entries(a.files || {}).map(([k, v]) => [k, { content: String(v) }]));
  if (!Object.keys(files).length) throw new Error("files bo'sh");
  const d = must(await gh(a.token, "POST", "/gists", { description: a.description, public: !!a.public, files }), a.token);
  return { id: d.id, url: d.html_url, public: d.public };
});
def("gh_delete_gist", "Gist'ni o'chirish (tasdiq kerak)", { gist_id: S("Gist ID") }, ["gist_id"], D, async (a) => {
  ask(a, `gist ${a.gist_id} o'chiriladi`);
  must(await gh(a.token, "DELETE", `/gists/${nm(a.gist_id, "gist_id")}`), a.token);
  return { deleted: a.gist_id };
});

// ═════════════ istalgan API va GraphQL ═════════════
def("gh_api", "Istalgan GitHub REST API so'rovi (boshqa tool'larda yo'q narsalar uchun). GET tokensiz ham ishlaydi. paginate=true: ro'yxatni sahifalab yig'adi. DELETE tasdiq talab qiladi", {
  method: S("GET, POST, PUT, PATCH yoki DELETE"), path: S("Masalan /repos/OWNER/REPO/pulls"), body: O("JSON tana (ixtiyoriy)"),
  accept: S("Accept sarlavha (masalan application/vnd.github.raw+json, application/vnd.github.diff)"), paginate: B("GET ro'yxatlarni ko'p sahifadan yig'ish"), limit: P.limit,
}, ["method", "path"], { t: "opt", ro: false, confirm: true }, async (a) => {
  const m = String(a.method || "").toUpperCase();
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(m)) throw new Error("Method noto'g'ri");
  if (m !== "GET" && !a.token) throw new Error("Yozish/o'chirish uchun token kerak");
  if (m === "DELETE") ask(a, "DELETE so'rovi ma'lumotni o'chiradi");
  const path = String(a.path || "");
  if (m === "GET" && a.paginate) return { items: await pages(a.token, path, { limit: Math.min(a.limit || 100, 1000) }) };
  const txt = /raw|diff|patch/i.test(a.accept || "");
  const x = await gh(a.token, m, path, a.body, { accept: a.accept, text: txt });
  must(x, a.token);
  return txt ? new Txt(String(x.data), true) : { status: x.status, data: x.data };
});
def("gh_graphql", "GitHub GraphQL so'rovi (murakkab ma'lumotlar uchun). O'chirish/ko'chirish/arxivlash mutatsiyalari tasdiq talab qiladi", { query: S("GraphQL query yoki mutation"), variables: O("O'zgaruvchilar (ixtiyoriy)") }, ["query"], D, async (a) => {
  const q = String(a.query || "");
  if (/\bmutation\b/i.test(q) && /(delete|remove|transfer|archive|close|merge)/i.test(q)) ask(a, "GraphQL mutatsiya ma'lumotni o'chirishi yoki o'zgartirishi mumkin");
  const x = await gh(a.token, "POST", "/graphql", only({ query: q, variables: a.variables }));
  must(x, a.token);
  return x.data;
});
