// GitHub O'QISH tool'lari. Public repolar uchun token kerak emas.
import {
  RAW, API, S, N, B, A, P, Txt, enc, c7, first, d10, trunc, lim, nm, rp, cp, b64bytes, bytesB64, tryText, cleanPath,
  gh, must, pages, repoInfo, resolveSha, rawGet, pool, makeFilter, def, R, RA,
} from "./gh-core.mjs";
import { fetchZip } from "./gh-zip.mjs";

const repoBrief = (x) => ({
  full_name: x.full_name, private: x.private, description: trunc(x.description, 100), language: x.language,
  stars: x.stargazers_count, forks: x.forks_count, updated: d10(x.pushed_at || x.updated_at), url: x.html_url,
});
const userOf = (u) => (u ? u.login : null);

// ═════════════ hisob, limit, foydalanuvchi ═════════════
def("gh_rate_limit", "GitHub API limiti: nechta so'rov qolgani (tokensiz 60/soat, tokenli 5000/soat) va qachon tiklanishi", {}, [], R, async (a) => {
  const d = must(await gh(a.token, "GET", "/rate_limit"), a.token);
  const f = (x) => ({ limit: x.limit, remaining: x.remaining, reset: new Date(x.reset * 1000).toISOString() });
  return { authenticated: !!a.token, core: f(d.resources.core), search: f(d.resources.search), graphql: f(d.resources.graphql) };
});

def("gh_whoami", "GitHub token kimniki ekanini va qanday ruxsatlari (scopes) borligini ko'rsatadi", {}, [], RA, async (a) => {
  const x = await gh(a.token, "GET", "/user");
  const d = must(x, a.token);
  return {
    login: d.login, name: d.name, id: d.id, url: d.html_url, public_repos: d.public_repos,
    private_repos: d.total_private_repos, plan: d.plan?.name, scopes: x.scopes || "(fine-grained token: scope ko'rsatilmaydi)",
  };
});

def("gh_get_user", "Istalgan GitHub foydalanuvchi yoki tashkilotning ochiq profili", { username: S("GitHub login") }, ["username"], R, async (a) => {
  const d = must(await gh(a.token, "GET", `/users/${nm(a.username, "username")}`), a.token);
  return {
    login: d.login, type: d.type, name: d.name, bio: d.bio, company: d.company, location: d.location, blog: d.blog,
    public_repos: d.public_repos, followers: d.followers, following: d.following, created: d10(d.created_at), url: d.html_url,
  };
});

def("gh_list_orgs", "Foydalanuvchi a'zo bo'lgan tashkilotlar (username bo'sh + token = o'zingiznikilar)", { username: S("GitHub login (ixtiyoriy)") }, [], R, async (a) => {
  const path = a.username ? `/users/${nm(a.username, "username")}/orgs` : "/user/orgs";
  if (!a.username && !a.token) throw new Error("username yoki token bering");
  return (await pages(a.token, path, { limit: lim(a, 50, 200) })).map((x) => ({ login: x.login, description: x.description }));
});

def("gh_list_starred", "Foydalanuvchi yulduzcha qo'ygan repolar (username bo'sh + token = o'zingiznikilar)", { username: S("GitHub login (ixtiyoriy)"), limit: P.limit }, [], R, async (a) => {
  const path = a.username ? `/users/${nm(a.username, "username")}/starred` : "/user/starred";
  if (!a.username && !a.token) throw new Error("username yoki token bering");
  return (await pages(a.token, path, { limit: lim(a, 30, 300) })).map(repoBrief);
});

// ═════════════ repolar ro'yxati va qidiruv ═════════════
def("gh_list_repos",
  "Repolar ro'yxati (sahifalash va filtr bilan). owner bo'sh + token = o'z repolaringiz (visibility: all/public/private); owner berilsa o'sha user/tashkilotning repolari",
  {
    owner: S("User yoki tashkilot (bo'sh = token egasi)"),
    visibility: S("all, public yoki private (faqat o'z repolaringiz uchun)"),
    affiliation: S("owner,collaborator,organization_member (faqat o'z repolaringiz uchun; default hammasi)"),
    sort: S("updated (default), pushed, created yoki full_name"),
    query: S("Nom yoki tavsifda shu so'z bor repolarnigina qoldirish (masalan: paradoks)"),
    limit: N("Nechta repo (default 100, eng ko'pi 1000)"),
    per_page: N("(eski parametr) limit bilan bir xil"),
    page: P.page,
  }, [], R, async (a) => {
    const tk = a.token;
    const L = lim({ limit: a.limit || a.per_page }, 100, 1000);
    const sort = ["updated", "pushed", "created", "full_name"].includes(a.sort) ? a.sort : "updated";
    let path;
    if (!a.owner) {
      if (!tk) throw new Error("owner bering yoki token bering");
      const q = [`sort=${sort}`, `affiliation=${enc(a.affiliation || "owner,collaborator,organization_member")}`];
      if (a.visibility && a.visibility !== "all") q.push(`visibility=${enc(a.visibility)}`);
      path = `/user/repos?${q.join("&")}`;
    } else {
      const u = nm(a.owner, "owner");
      let me = null;
      if (tk) { const x = await gh(tk, "GET", "/user"); if (x.ok) me = x.data.login; }
      if (me && me.toLowerCase() === u.toLowerCase()) {
        const q = [`sort=${sort}`, "affiliation=owner"];
        if (a.visibility && a.visibility !== "all") q.push(`visibility=${enc(a.visibility)}`);
        path = `/user/repos?${q.join("&")}`;
      } else {
        const org = await gh(tk, "GET", `/orgs/${u}/repos?type=all&per_page=1`);
        path = org.ok ? `/orgs/${u}/repos?type=all&sort=${sort}` : `/users/${u}/repos?type=owner&sort=${sort}`;
      }
    }
    const items = await pages(tk, path, { limit: a.query ? 1000 : L, page: a.query ? null : a.page });
    let rows = items;
    if (a.query) {
      const q = String(a.query).toLowerCase();
      rows = items.filter((x) => `${x.name} ${x.description || ""}`.toLowerCase().includes(q));
    }
    rows = rows.slice(0, L);
    return {
      count: rows.length, scanned: items.length,
      repos: rows.map((x) => ({
        full_name: x.full_name, private: x.private, fork: x.fork, archived: x.archived, language: x.language,
        stars: x.stargazers_count, updated: d10(x.pushed_at || x.updated_at), default_branch: x.default_branch,
        description: trunc(x.description, 90),
      })),
    };
  });

def("gh_search_repos", "GitHub'da hamma public repolar ichidan qidirish. Masalan: 'telegram bot language:python stars:>50'", {
  q: S("Qidiruv so'rovi (GitHub search sintaksisi)"), sort: S("stars, forks, updated, help-wanted-issues"), order: S("desc yoki asc"), limit: P.limit,
}, ["q"], R, async (a) => {
  const d = must(await gh(a.token, "GET", `/search/repositories?q=${enc(a.q)}${a.sort ? "&sort=" + enc(a.sort) : ""}${a.order ? "&order=" + enc(a.order) : ""}&per_page=${lim(a, 15, 50)}`), a.token);
  return { total: d.total_count, items: d.items.map(repoBrief) };
});

def("gh_search_code", "Kod ichidan qidirish (GitHub talabi: token majburiy). Masalan: q='aiogram Router', repo='user/repo'", {
  q: S("Qidiriladigan matn"), repo: S("owner/repo bilan cheklash"), user: S("Shu foydalanuvchi/tashkilot repolari bilan cheklash"),
  language: S("Dasturlash tili"), path: S("Yo'l filtri"), limit: P.limit,
}, ["q"], RA, async (a) => {
  const q = [a.q, a.repo && `repo:${a.repo}`, a.user && `user:${a.user}`, a.language && `language:${a.language}`, a.path && `path:${a.path}`].filter(Boolean).join(" ");
  const d = must(await gh(a.token, "GET", `/search/code?q=${enc(q)}&per_page=${lim(a, 15, 50)}`, undefined, { accept: "application/vnd.github.text-match+json" }), a.token);
  return {
    total: d.total_count,
    items: d.items.map((x) => ({ repo: x.repository.full_name, path: x.path, url: x.html_url, fragments: (x.text_matches || []).slice(0, 2).map((m) => trunc(m.fragment, 300)) })),
  };
});

def("gh_search_issues", "Issue va PR'lar ichidan qidirish. Masalan: q='is:open label:bug repo:user/repo'", {
  q: S("Qidiruv so'rovi"), type: S("issue yoki pr (ixtiyoriy)"), state: S("open yoki closed (ixtiyoriy)"), limit: P.limit,
}, ["q"], R, async (a) => {
  const q = [a.q, a.type === "issue" && "is:issue", a.type === "pr" && "is:pr", a.state && `state:${a.state}`].filter(Boolean).join(" ");
  const d = must(await gh(a.token, "GET", `/search/issues?q=${enc(q)}&per_page=${lim(a, 20, 50)}`), a.token);
  return {
    total: d.total_count,
    items: d.items.map((x) => ({
      repo: x.repository_url.split("/").slice(-2).join("/"), number: x.number, title: x.title, state: x.state,
      pr: !!x.pull_request, user: userOf(x.user), labels: x.labels.map((l) => l.name), comments: x.comments, updated: d10(x.updated_at), url: x.html_url,
    })),
  };
});

def("gh_search_users", "GitHub foydalanuvchi yoki tashkilotlarni qidirish", { q: S("Qidiruv so'rovi"), limit: P.limit }, ["q"], R, async (a) => {
  const d = must(await gh(a.token, "GET", `/search/users?q=${enc(a.q)}&per_page=${lim(a, 15, 50)}`), a.token);
  return { total: d.total_count, items: d.items.map((x) => ({ login: x.login, type: x.type, url: x.html_url })) };
});

// ═════════════ repo ma'lumoti ═════════════
def("gh_repo_info", "Repo haqida to'liq ma'lumot: tavsif, tillar (foizda), topic'lar, litsenziya, yulduz/fork, hajm, sanalar, clone manzillari", {
  owner: P.owner, repo: P.repo,
}, ["owner", "repo"], R, async (a) => {
  const { o, r, base } = rp(a);
  const [d, lg] = await Promise.all([repoInfo(a.token, o, r), gh(a.token, "GET", `${base}/languages`)]);
  let languages;
  if (lg.ok && lg.data) {
    const tot = Object.values(lg.data).reduce((x, y) => x + y, 0) || 1;
    languages = Object.fromEntries(Object.entries(lg.data).map(([k, v]) => [k, Math.round((v / tot) * 1000) / 10 + "%"]));
  }
  return {
    full_name: d.full_name, description: d.description, private: d.private, fork: d.fork, archived: d.archived, default_branch: d.default_branch,
    language: d.language, languages, topics: d.topics, license: d.license?.spdx_id, stars: d.stargazers_count, forks: d.forks_count,
    watchers: d.subscribers_count, open_issues: d.open_issues_count, size_kb: d.size, created: d10(d.created_at), pushed: d.pushed_at,
    homepage: d.homepage, has_pages: d.has_pages, url: d.html_url, clone_https: d.clone_url, clone_ssh: d.ssh_url,
    parent: d.parent?.full_name, permissions: d.permissions,
  };
});

def("gh_get_readme", "Repo README faylini o'qish", { owner: P.owner, repo: P.repo, ref: P.ref, max_chars: N("Eng ko'pi bilan nechta belgi (default 20000)") }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "GET", `${base}/readme${a.ref ? "?ref=" + enc(a.ref) : ""}`), a.token);
  const txt = tryText(b64bytes(d.content)) ?? "(matn emas)";
  return new Txt(`# ${d.path} (${d.size} bytes)\n\n${trunc(txt, Math.min(a.max_chars || 20000, 100000))}`, true);
});

def("gh_list_dir", "Repo papkasidagi fayllar ro'yxati (path bo'sh = ildiz)", { owner: P.owner, repo: P.repo, path: P.path, ref: P.ref }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const p = cp(a.path);
  const d = must(await gh(a.token, "GET", `${base}/contents${p ? "/" + p : ""}${a.ref ? "?ref=" + enc(a.ref) : ""}`), a.token);
  return Array.isArray(d) ? d.map((x) => ({ name: x.name, type: x.type, size: x.size, path: x.path })) : { name: d.name, type: d.type, size: d.size, path: d.path, note: "Bu fayl: gh_get_file ishlating" };
});

// fayl ma'lumotini olish. Tokensiz: avval raw.githubusercontent.com (API limitiga tegmaydi), keyin API.
// 1 MB dan kattasi uchun blob API.
async function fileData(tk, o, r, path, ref) {
  const base = `/repos/${o}/${r}`;
  if (!tk) {
    const refPath = ref ? String(ref).split("/").map(enc).join("/") : "HEAD";
    const x = await rawGet(null, `${RAW}/${o}/${r}/${refPath}/${cp(path)}`);
    if (x.ok) return { path: cleanPath(path), sha: null, size: x.bytes.length, bytes: x.bytes };
  }
  const cx = await gh(tk, "GET", `${base}/contents/${cp(path)}${ref ? "?ref=" + enc(ref) : ""}`);
  if (!tk && !cx.ok && (cx.status === 403 || cx.status === 429)) throw new Error(`Fayl topilmadi: ${path} (raw 404). Yo'l va branch/ref to'g'riligini tekshiring; private repo bo'lsa token bering`);
  const d = must(cx, tk);
  if (Array.isArray(d)) throw new Error("Bu papka: gh_list_dir (yoki tokensiz gh_get_tree) ishlating.");
  if (d.type === "submodule") throw new Error(`Bu submodule (${d.submodule_git_url || ""}).`);
  if (d.type === "symlink") return { path: d.path, sha: d.sha, size: d.size, symlink: d.target };
  let b64 = d.content;
  if (!b64 || d.encoding === "none") b64 = must(await gh(tk, "GET", `${base}/git/blobs/${d.sha}`), tk).content;
  return { path: d.path, sha: d.sha, size: d.size, bytes: b64bytes(b64) };
}
function fmtFile(f, a = {}) {
  if (f.symlink) return { path: f.path, symlink_to: f.symlink };
  const text = tryText(f.bytes);
  if (text === null) {
    const out = { path: f.path, sha: f.sha, size: f.size, binary: true };
    if (f.size <= 45000) out.base64 = bytesB64(f.bytes);
    else out.note = "Binary fayl katta: base64 ko'rsatilmadi (gh_archive_link bilan yuklab oling)";
    return out;
  }
  let body = text, range = "";
  const lines = text.split("\n");
  if (a.start_line || a.end_line) {
    const s = Math.max(parseInt(a.start_line) || 1, 1), e = Math.min(parseInt(a.end_line) || lines.length, lines.length);
    body = lines.slice(s - 1, e).join("\n");
    range = ` | satrlar ${s}-${e}`;
  }
  const max = Math.min(parseInt(a.max_chars) || 100000, 150000);
  if (body.length > max) body = body.slice(0, max) + "\n...(qirqildi: start_line/end_line bilan qismlab oling)";
  return new Txt(`path: ${f.path} | sha: ${f.sha ? c7(f.sha) : "-"} | ${f.size} bytes | ${lines.length} satr${range}\n-----\n${body}`, true);
}

def("gh_get_file", "Repodagi fayl matnini o'qish (1 MB dan kattasi ham, binary bo'lsa base64). start_line/end_line bilan qismini olish mumkin", {
  owner: P.owner, repo: P.repo, path: P.path, ref: P.ref,
  start_line: N("Boshlanish satri"), end_line: N("Tugash satri"), max_chars: N("Eng ko'pi bilan belgi (default 100000)"),
}, ["owner", "repo", "path"], R, async (a) => {
  const { o, r } = rp(a);
  return fmtFile(await fileData(a.token, o, r, a.path, a.ref), a);
});

def("gh_get_files", "Bir nechta faylni bir martada o'qish (eng ko'pi 20 ta)", {
  owner: P.owner, repo: P.repo, paths: A("Fayl yo'llari ro'yxati"), ref: P.ref, max_chars: N("Har bir fayl uchun eng ko'pi belgi (default 15000)"),
}, ["owner", "repo", "paths"], R, async (a) => {
  const { o, r } = rp(a);
  const paths = (Array.isArray(a.paths) ? a.paths : []).slice(0, 20);
  if (!paths.length) throw new Error("paths bo'sh");
  const per = Math.min(a.max_chars || 15000, 60000);
  const got = await pool(paths, 5, (p) => fileData(a.token, o, r, p, a.ref));
  const out = got.map((g, i) => {
    if (g.error) return `===== ${paths[i]} =====\nXATO: ${g.error}`;
    const t = g.bytes ? tryText(g.bytes) : null;
    if (g.symlink) return `===== ${g.path} =====\n(symlink → ${g.symlink})`;
    if (t === null) return `===== ${g.path} (${g.size} bytes) =====\n(binary fayl)`;
    return `===== ${g.path} (${g.size} bytes) =====\n${trunc(t, per)}`;
  });
  return new Txt(out.join("\n\n"), true);
});

def("gh_get_tree", "Repo fayl daraxti (hamma fayllar yo'li va hajmi bilan), prefiks/glob filtri bilan. Papka ro'yxati o'rnida ham ishlatiladi. Public repo uchun token kerak emas (API limitisiz)", {
  owner: P.owner, repo: P.repo, ref: P.ref, prefix: S("Faqat shu papka ichidagilar, masalan src/"),
  include: P.include, exclude: P.exclude, max_entries: N("Eng ko'pi bilan nechta yo'l (default 500, eng ko'pi 3000)"),
}, ["owner", "repo"], R, async (a) => {
  const c = await repoFiles(a, { maxFile: Infinity, skipDefaults: false });
  const pre = a.prefix ? String(a.prefix).replace(/^\/+/, "") : "";
  const rows = c.files.filter((e) => !pre || e.path.startsWith(pre));
  const max = Math.min(a.max_entries || 500, 3000);
  const lines = rows.slice(0, max).map((e) => `${String(e.size).padStart(8)}  ${e.path}`);
  const head = `# ${c.o}/${c.r} @ ${c.ref} (${c7(c.sha)}) | manba: ${c.mode}: ${rows.length} fayl${rows.length > max ? `, birinchi ${max} tasi` : ""}${c.truncated ? " | DIQQAT: GitHub daraxtni to'liq bermadi (juda katta repo), prefix bilan qismlab oling" : ""}`;
  return new Txt(head + "\n" + lines.join("\n"), true);
});

// ═════════════ clone va grep (raw orqali: API limitiga deyarli tegmaydi) ═════════════
// Repo fayllarini yig'ish. Tokensiz: ZIP orqali (API limitisiz), zip bo'lmasa API. Tokenli: API (private ham).
export async function repoFiles(a, { maxFile, skipDefaults }) {
  const tk = a.token;
  const { o, r } = rp(a);
  const viaApi = async () => {
    const info = await repoInfo(tk, o, r);
    const ref = a.ref || info.default_branch;
    const sha = await resolveSha(tk, o, r, ref);
    const tr = must(await gh(tk, "GET", `/repos/${o}/${r}/git/trees/${sha}?recursive=1`), tk);
    return {
      mode: "api", info, ref, sha, truncated: !!tr.truncated,
      entries: tr.tree.filter((e) => e.type === "blob"),
      get: async (e) => {
        const res = await rawGet(tk, `${RAW}/${o}/${r}/${sha}/${cp(e.path)}`);
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.bytes;
      },
    };
  };
  const viaZip = async () => {
    const z = await fetchZip(null, o, r, a.ref);
    return {
      mode: "zip (tokensiz, API limitisiz)", info: { private: false, description: null }, ref: a.ref || "HEAD (default branch)", sha: z.sha || a.ref || "HEAD", truncated: false,
      entries: z.files, get: (e) => e.read(),
    };
  };
  let src;
  if (tk) src = await viaApi();
  else {
    try { src = await viaZip(); } catch (ze) {
      try { src = await viaApi(); } catch (ae) {
        if (ae.status === 403 || ae.status === 429) throw new Error(`${ze.message} (API limiti ham tugagan)`);
        throw new Error(`${ae.message} | ZIP yo'li ham ishlamadi: ${ze.message}`);
      }
    }
  }
  const filt = makeFilter({ include: a.include, exclude: a.exclude, skipDefaults });
  const skipped = { excluded: 0, binary: 0, default: 0, nomatch: 0, too_large: [], failed: [], non_text: [] };
  const files = [];
  for (const e of src.entries) {
    const why = filt(e.path);
    if (why) { if (why !== "nomatch") skipped[why]++; continue; }
    if (e.size > maxFile) { skipped.too_large.push(`${e.path} (${e.size}B)`); continue; }
    files.push(e);
  }
  files.sort((x, y) => (x.path.includes("/") - y.path.includes("/")) || x.path.localeCompare(y.path));
  return { o, r, ...src, files, skipped, tk };
}
function skippedLine(s) {
  const p = [];
  if (s.default) p.push(`standart(${s.default})`);
  if (s.binary) p.push(`binary(${s.binary})`);
  if (s.excluded) p.push(`exclude(${s.excluded})`);
  if (s.too_large.length) p.push(`katta(${s.too_large.length}): ${s.too_large.slice(0, 8).join(", ")}${s.too_large.length > 8 ? ", ..." : ""}`);
  if (s.non_text.length) p.push(`matn emas(${s.non_text.length}): ${s.non_text.slice(0, 6).join(", ")}`);
  if (s.failed.length) p.push(`o'qilmadi(${s.failed.length}): ${s.failed.slice(0, 6).join(", ")}`);
  return p.length ? "Tashlab ketildi: " + p.join(" | ") : "";
}

def("gh_clone",
  "Reponi 'clone' qilish: butun repo fayllarini matn ko'rinishida o'qib beradi (fayl ro'yxati + mazmuni). PUBLIC repo uchun TOKEN KERAK EMAS; private uchun token bering. Katta repo bo'lsa javob qismlarga bo'linadi: next offset bilan qayta chaqiring",
  {
    owner: P.owner, repo: P.repo, ref: P.ref, include: P.include, exclude: P.exclude,
    max_file_bytes: N("Bundan katta fayllar tashlab ketiladi (default 150000)"),
    max_chars: N("Bitta javobdagi eng ko'p belgi (default 60000, eng ko'pi 150000)"),
    offset: N("Qaysi fayldan davom ettirish (oldingi javobdagi offset)"),
    skip_defaults: B("true = node_modules, dist, lock fayllar va h.k. ham olinsin (default false)"),
  }, ["owner", "repo"], R, async (a) => {
    const maxFile = Math.min(Math.max(parseInt(a.max_file_bytes) || 150000, 1000), 1000000);
    const budget = Math.min(Math.max(parseInt(a.max_chars) || 60000, 2000), 150000);
    const c = await repoFiles(a, { maxFile, skipDefaults: a.skip_defaults !== true });
    const { files, skipped } = c;
    const start = Math.max(parseInt(a.offset) || 0, 0);
    let i = start, used = 0;
    const blocks = [];
    while (i < files.length && used < budget) {
      const batch = files.slice(i, i + 8);
      const got = await pool(batch, 8, (e) => c.get(e));
      let stop = false;
      for (let k = 0; k < batch.length; k++) {
        const e = batch[k], g = got[k];
        if (g && g.error) { skipped.failed.push(`${e.path} (${g.error})`); i++; continue; }
        const txt = tryText(g);
        if (txt === null) { skipped.non_text.push(e.path); i++; continue; }
        const head = `===== ${e.path} (${e.size} bytes) =====\n`;
        const remain = budget - used;
        if (head.length + txt.length > remain) {
          if (blocks.length) { stop = true; break; }
          blocks.push(head + txt.slice(0, Math.max(remain - head.length, 500)) + "\n...(fayl qirqildi: gh_get_file bilan start_line/end_line orqali to'liq oling)");
          used = budget; i++; stop = true; break;
        }
        blocks.push(head + txt);
        used += head.length + txt.length + 1;
        i++;
      }
      if (stop) break;
    }
    const done = i >= files.length;
    const out = [
      `# ${c.o}/${c.r} @ ${c.ref} (${c7(c.sha)}) | ${c.info.private ? "private" : "public"} | manba: ${c.mode}`,
      c.info.description ? `> ${c.info.description}` : "",
      `Fayllar: ${files.length} ta mos | bu javobda: #${start + 1}..#${i} (${blocks.length} ta fayl matni)`,
      done ? "Holat: hammasi o'qildi" : `Holat: DAVOMI BOR, offset=${i} bilan qayta chaqiring`,
      skippedLine(skipped),
      c.truncated ? "DIQQAT: GitHub daraxtni to'liq bermadi (juda katta repo): include bilan qismlab oling" : "",
      `ZIP: https://codeload.github.com/${c.o}/${c.r}/zip/${c.sha}${c.info.private ? " (private: faqat token bilan)" : ""}`,
      `git clone --depth 1 https://github.com/${c.o}/${c.r}.git`,
    ].filter(Boolean);
    if (start === 0) out.push("", "## Fayllar", ...files.slice(0, 400).map((e) => `${e.path} (${e.size})`), files.length > 400 ? `...(+${files.length - 400} ta)` : "");
    out.push("", ...blocks.map((b) => b + "\n"));
    return new Txt(out.join("\n"), true);
  });

def("gh_grep", "Repo ichidan matn yoki regex bo'yicha qidirish (qator raqami bilan). Public repo uchun token kerak emas", {
  owner: P.owner, repo: P.repo, ref: P.ref, pattern: S("Qidiriladigan matn (yoki regex, agar regex=true)"),
  regex: B("true = pattern regex sifatida"), case_sensitive: B("Katta-kichik harf farqlansinmi (default yo'q)"),
  context: N("Har bir topilma atrofidagi qatorlar soni (0-3)"), include: P.include, exclude: P.exclude,
  max_results: N("Eng ko'pi bilan topilma (default 100, eng ko'pi 500)"), max_files: N("Eng ko'pi bilan nechta fayl skanerlansin (default 300, eng ko'pi 1500)"),
}, ["owner", "repo", "pattern"], R, async (a) => {
  const pat = String(a.pattern || "");
  if (!pat) throw new Error("pattern bo'sh");
  let re;
  try { re = new RegExp(a.regex ? pat : pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), a.case_sensitive ? "" : "i"); } catch (e) { throw new Error("Regex noto'g'ri: " + e.message); }
  const c = await repoFiles(a, { maxFile: 250000, skipDefaults: true });
  const maxFiles = Math.min(Math.max(parseInt(a.max_files) || 300, 1), 1500);
  const maxRes = Math.min(Math.max(parseInt(a.max_results) || 100, 1), 500);
  const ctx = Math.min(Math.max(parseInt(a.context) || 0, 0), 3);
  const scan = c.files.slice(0, maxFiles);
  const hits = [];
  let scanned = 0, matchedFiles = 0;
  for (let i = 0; i < scan.length && hits.length < maxRes; i += 10) {
    const batch = scan.slice(i, i + 10);
    const got = await pool(batch, 10, (e) => c.get(e));
    for (let k = 0; k < batch.length && hits.length < maxRes; k++) {
      const g = got[k];
      if (!g || g.error) continue;
      const txt = tryText(g);
      if (txt === null) continue;
      scanned++;
      const lines = txt.split("\n");
      let any = false, printed = -1;
      for (let n = 0; n < lines.length && hits.length < maxRes; n++) {
        if (!re.test(lines[n].slice(0, 2000))) continue;
        any = true;
        const from = Math.max(0, n - ctx, printed + 1);
        if (ctx && printed >= 0 && from > printed + 1) hits.push("--");
        for (let x = from; x <= Math.min(lines.length - 1, n + ctx); x++) {
          hits.push(`${batch[k].path}${x === n ? ":" : "-"}${x + 1}${x === n ? ":" : "-"} ${trunc(lines[x], 240)}`);
          printed = x;
        }
      }
      if (ctx && any) hits.push("--");
      if (any) matchedFiles++;
    }
  }
  const head = `# grep "${pat}" ${c.o}/${c.r} @ ${c.ref} (${c7(c.sha)}) | skanerlandi: ${scanned}/${c.files.length} fayl | topilgan fayllar: ${matchedFiles}${hits.length >= maxRes ? " | LIMITGA yetdi (max_results oshiring yoki include bilan toraytiring)" : ""}${c.files.length > maxFiles ? ` | DIQQAT: faqat birinchi ${maxFiles} fayl skanerlandi` : ""}`;
  return new Txt([head, skippedLine(c.skipped), ...hits].filter(Boolean).join("\n"), true);
});

def("gh_archive_link", "Reponi ZIP/TAR qilib yuklab olish havolalari va git clone buyrug'i", { owner: P.owner, repo: P.repo, ref: P.ref }, ["owner", "repo"], R, async (a) => {
  const { o, r } = rp(a);
  const info = await repoInfo(a.token, o, r);
  const sha = await resolveSha(a.token, o, r, a.ref || info.default_branch);
  return {
    ref: a.ref || info.default_branch, sha, private: info.private,
    zip: `https://codeload.github.com/${o}/${r}/zip/${sha}`, tar_gz: `https://codeload.github.com/${o}/${r}/tar.gz/${sha}`,
    api_zipball: `${API}/repos/${o}/${r}/zipball/${sha}`,
    git_clone: `git clone https://github.com/${o}/${r}.git`, git_clone_shallow: `git clone --depth 1 https://github.com/${o}/${r}.git`,
    note: info.private ? "Private repo: havolalar faqat token (Authorization sarlavhasi) bilan ochiladi" : "Public repo: havolalar tokensiz ochiladi",
  };
});

// ═════════════ branch, tag, commit ═════════════
def("gh_list_branches", "Branch'lar ro'yxati (himoyalangan yoki yo'qligi bilan)", { owner: P.owner, repo: P.repo, limit: P.limit, page: P.page }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/branches`, { limit: lim(a, 50, 300), page: a.page })).map((x) => ({ name: x.name, sha: c7(x.commit.sha), protected: x.protected }));
});

def("gh_list_tags", "Tag'lar ro'yxati", { owner: P.owner, repo: P.repo, limit: P.limit, page: P.page }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/tags`, { limit: lim(a, 50, 300), page: a.page })).map((x) => ({ name: x.name, sha: c7(x.commit.sha) }));
});

def("gh_list_commits", "Commit tarixi (branch, fayl, muallif yoki sana bo'yicha filtr bilan)", {
  owner: P.owner, repo: P.repo, sha: S("Branch, tag yoki SHA (bo'sh = default branch)"), path: S("Faqat shu fayl/papkaga tegishli commitlar"),
  author: S("Muallif login yoki email"), since: S("Shu sanadan (ISO 8601)"), until: S("Shu sanagacha (ISO 8601)"), limit: P.limit, page: P.page,
}, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const q = [a.sha && "sha=" + enc(a.sha), a.path && "path=" + enc(a.path), a.author && "author=" + enc(a.author), a.since && "since=" + enc(a.since), a.until && "until=" + enc(a.until)].filter(Boolean).join("&");
  const items = await pages(a.token, `${base}/commits${q ? "?" + q : ""}`, { limit: lim(a, 20, 200), page: a.page });
  return items.map((x) => ({ sha: c7(x.sha), full: x.sha, message: first(x.commit.message), author: x.author?.login || x.commit.author?.name, date: x.commit.author?.date, url: x.html_url }));
});

const fileRow = (f, withPatch) => ({
  file: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, renamed_from: f.previous_filename,
  patch: withPatch ? trunc(f.patch, 4000) : undefined,
});

def("gh_get_commit", "Bitta commit tafsiloti: xabar, muallif, o'zgargan fayllar (+/-), ixtiyoriy patch yoki to'liq diff", {
  owner: P.owner, repo: P.repo, ref: S("Commit SHA (yoki branch/tag)"), include_patch: B("Har bir faylning patch qismini ham ko'rsatish"),
  format: S("'diff' = to'liq diff matni"),
}, ["owner", "repo", "ref"], R, async (a) => {
  const { base } = rp(a);
  if (a.format === "diff") {
    const x = await gh(a.token, "GET", `${base}/commits/${enc(a.ref)}`, undefined, { accept: "application/vnd.github.diff", text: true });
    return new Txt(trunc(must(x, a.token), 120000), true);
  }
  const d = must(await gh(a.token, "GET", `${base}/commits/${enc(a.ref)}`), a.token);
  return {
    sha: d.sha, message: d.commit.message, author: d.author?.login || d.commit.author?.name, date: d.commit.author?.date, url: d.html_url,
    parents: d.parents.map((p) => c7(p.sha)), stats: d.stats, files_total: d.files?.length || 0, files: (d.files || []).slice(0, 100).map((f) => fileRow(f, a.include_patch)),
  };
});

def("gh_compare", "Ikki branch/tag/commit'ni taqqoslash: nechta commit oldinda/ortda, o'zgargan fayllar", {
  owner: P.owner, repo: P.repo, base: S("Asos (branch/tag/SHA)"), head: S("Taqqoslanadigan (branch/tag/SHA)"), include_patch: B("Patch qismlari ham"),
}, ["owner", "repo", "base", "head"], R, async (a) => {
  const { base } = rp(a);
  const d = must(await gh(a.token, "GET", `${base}/compare/${enc(a.base)}...${enc(a.head)}`), a.token);
  return {
    status: d.status, ahead_by: d.ahead_by, behind_by: d.behind_by, total_commits: d.total_commits, url: d.html_url,
    commits: d.commits.slice(0, 30).map((x) => ({ sha: c7(x.sha), message: first(x.commit.message), author: x.author?.login || x.commit.author?.name })),
    files: (d.files || []).slice(0, 100).map((f) => fileRow(f, a.include_patch)),
  };
});

// ═════════════ release, contributors, forks ═════════════
const relRow = (x) => ({
  id: x.id, tag: x.tag_name, name: x.name, draft: x.draft, prerelease: x.prerelease, published: d10(x.published_at), url: x.html_url,
  body: trunc(x.body, 3000),
  assets: (x.assets || []).map((s) => ({ name: s.name, size_kb: Math.round(s.size / 1024), downloads: s.download_count, url: s.browser_download_url })),
});
def("gh_list_releases", "Release'lar ro'yxati", { owner: P.owner, repo: P.repo, limit: P.limit, page: P.page }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/releases`, { limit: lim(a, 10, 100), page: a.page })).map((x) => ({ ...relRow(x), body: trunc(x.body, 300) }));
});
def("gh_get_release", "Bitta release (tag bo'yicha yoki 'latest'): izoh va yuklab olinadigan fayllar", { owner: P.owner, repo: P.repo, tag: S("Tag nomi yoki 'latest' (default latest)"), id: N("Release ID (ixtiyoriy)") }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const tag = a.tag || "latest";
  const path = a.id ? `${base}/releases/${parseInt(a.id)}` : tag === "latest" ? `${base}/releases/latest` : `${base}/releases/tags/${enc(tag)}`;
  return relRow(must(await gh(a.token, "GET", path), a.token));
});
def("gh_list_contributors", "Repo hissadorlari (commit soni bo'yicha)", { owner: P.owner, repo: P.repo, limit: P.limit }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/contributors`, { limit: lim(a, 30, 200) })).map((x) => ({ login: x.login, contributions: x.contributions, url: x.html_url }));
});
def("gh_list_forks", "Repo fork'lari", { owner: P.owner, repo: P.repo, sort: S("newest, oldest, stargazers, watchers"), limit: P.limit }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/forks${a.sort ? "?sort=" + enc(a.sort) : ""}`, { limit: lim(a, 30, 200) })).map((x) => ({ full_name: x.full_name, stars: x.stargazers_count, updated: d10(x.pushed_at), url: x.html_url }));
});

// ═════════════ issue va PR ═════════════
def("gh_list_issues", "Issue'lar ro'yxati (PR'lar chiqarilmaydi, include_prs=true bo'lsa chiqadi)", {
  owner: P.owner, repo: P.repo, state: S("open, closed yoki all (default open)"), labels: S("Vergul bilan label'lar"), assignee: S("Login yoki 'none'/'*'"),
  creator: S("Muallif logini"), since: S("Shu sanadan keyin yangilanganlar (ISO)"), include_prs: B("PR'larni ham ko'rsatish"), limit: P.limit, per_page: N("(eski) limit bilan bir xil"), page: P.page,
}, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const st = ["open", "closed", "all"].includes(a.state) ? a.state : "open";
  const q = [`state=${st}`, a.labels && "labels=" + enc(a.labels), a.assignee && "assignee=" + enc(a.assignee), a.creator && "creator=" + enc(a.creator), a.since && "since=" + enc(a.since)].filter(Boolean).join("&");
  const items = await pages(a.token, `${base}/issues?${q}`, { limit: lim({ limit: a.limit || a.per_page }, 30, 200), page: a.page });
  return items.filter((x) => a.include_prs || !x.pull_request).map((x) => ({
    number: x.number, title: x.title, state: x.state, user: userOf(x.user), labels: x.labels.map((l) => l.name), comments: x.comments, pr: !!x.pull_request, updated: d10(x.updated_at), url: x.html_url,
  }));
});

const cmtRow = (x) => ({ id: x.id, user: userOf(x.user), date: x.created_at, body: trunc(x.body, 2500) });
def("gh_get_issue", "Bitta issue/PR tafsiloti (comments=true bo'lsa muhokamasi ham)", { owner: P.owner, repo: P.repo, number: P.number, comments: B("Izohlarni ham olish") }, ["owner", "repo", "number"], R, async (a) => {
  const { base } = rp(a);
  const n = parseInt(a.number);
  const d = must(await gh(a.token, "GET", `${base}/issues/${n}`), a.token);
  const out = {
    number: d.number, title: d.title, state: d.state, state_reason: d.state_reason, user: userOf(d.user), labels: d.labels.map((l) => l.name),
    assignees: d.assignees.map((u) => u.login), milestone: d.milestone?.title, comments_count: d.comments, created: d.created_at, updated: d.updated_at,
    pr: !!d.pull_request, url: d.html_url, body: trunc(d.body, 8000),
  };
  if (a.comments) out.comments = (await pages(a.token, `${base}/issues/${n}/comments`, { limit: 50 })).map(cmtRow);
  return out;
});
def("gh_list_comments", "Issue yoki PR muhokamasidagi izohlar", { owner: P.owner, repo: P.repo, number: P.number, limit: P.limit }, ["owner", "repo", "number"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/issues/${parseInt(a.number)}/comments`, { limit: lim(a, 50, 200) })).map(cmtRow);
});
def("gh_list_labels", "Repo label'lari", { owner: P.owner, repo: P.repo }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/labels`, { limit: 200 })).map((x) => ({ name: x.name, color: x.color, description: x.description }));
});

def("gh_list_pulls", "Pull request'lar ro'yxati", {
  owner: P.owner, repo: P.repo, state: S("open, closed yoki all (default open)"), base: S("Qaysi branchga (ixtiyoriy)"), head: S("user:branch (ixtiyoriy)"),
  sort: S("created, updated, popularity"), limit: P.limit, page: P.page,
}, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const st = ["open", "closed", "all"].includes(a.state) ? a.state : "open";
  const q = [`state=${st}`, a.base && "base=" + enc(a.base), a.head && "head=" + enc(a.head), a.sort && "sort=" + enc(a.sort)].filter(Boolean).join("&");
  return (await pages(a.token, `${base}/pulls?${q}`, { limit: lim(a, 30, 200), page: a.page })).map((x) => ({
    number: x.number, title: x.title, state: x.state, draft: x.draft, merged: !!x.merged_at, user: userOf(x.user), head: x.head.ref, base: x.base.ref, created: d10(x.created_at), updated: d10(x.updated_at), url: x.html_url,
  }));
});
def("gh_get_pull", "PR tafsiloti: tavsif, merge holati, o'zgargan fayllar; ixtiyoriy review va kod izohlari", {
  owner: P.owner, repo: P.repo, number: P.number, include_files: B("Fayllar ro'yxati (default true)"), include_reviews: B("Review'lar"), include_comments: B("Kod ustidagi izohlar"),
}, ["owner", "repo", "number"], R, async (a) => {
  const { base } = rp(a);
  const n = parseInt(a.number);
  const d = must(await gh(a.token, "GET", `${base}/pulls/${n}`), a.token);
  const out = {
    number: d.number, title: d.title, state: d.state, draft: d.draft, merged: d.merged, mergeable: d.mergeable, mergeable_state: d.mergeable_state, user: userOf(d.user),
    head: { ref: d.head.ref, sha: c7(d.head.sha), repo: d.head.repo?.full_name }, base: { ref: d.base.ref },
    commits: d.commits, additions: d.additions, deletions: d.deletions, changed_files: d.changed_files, labels: d.labels.map((l) => l.name),
    reviewers_requested: (d.requested_reviewers || []).map((u) => u.login), created: d.created_at, url: d.html_url, body: trunc(d.body, 6000),
  };
  if (a.include_files !== false) out.files = (await pages(a.token, `${base}/pulls/${n}/files`, { limit: 100 })).map((f) => fileRow(f, false));
  if (a.include_reviews) out.reviews = (await pages(a.token, `${base}/pulls/${n}/reviews`, { limit: 50 })).map((x) => ({ user: userOf(x.user), state: x.state, body: trunc(x.body, 1500) }));
  if (a.include_comments) out.review_comments = (await pages(a.token, `${base}/pulls/${n}/comments`, { limit: 100 })).map((x) => ({ user: userOf(x.user), path: x.path, line: x.line, body: trunc(x.body, 1500) }));
  return out;
});
def("gh_get_pull_diff", "PR ning to'liq diff matni", { owner: P.owner, repo: P.repo, number: P.number, max_chars: N("Eng ko'pi belgi (default 40000, eng ko'pi 150000)") }, ["owner", "repo", "number"], R, async (a) => {
  const { base } = rp(a);
  const x = await gh(a.token, "GET", `${base}/pulls/${parseInt(a.number)}`, undefined, { accept: "application/vnd.github.diff", text: true });
  return new Txt(trunc(must(x, a.token), Math.min(a.max_chars || 40000, 150000)), true);
});

// ═════════════ GitHub Actions ═════════════
def("gh_list_workflows", "Repo workflow'lari (GitHub Actions)", { owner: P.owner, repo: P.repo }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/actions/workflows`, { limit: 100, key: "workflows" })).map((x) => ({ id: x.id, name: x.name, path: x.path, state: x.state }));
});
def("gh_list_runs", "Workflow ishga tushirishlar (run) ro'yxati: holat, branch, natija", {
  owner: P.owner, repo: P.repo, workflow_id: S("Workflow ID yoki fayl nomi (masalan build.yml), ixtiyoriy"), branch: S("Branch filtri"), event: S("push, pull_request, workflow_dispatch..."),
  status: S("queued, in_progress, completed, success, failure ..."), limit: P.limit,
}, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const q = [a.branch && "branch=" + enc(a.branch), a.event && "event=" + enc(a.event), a.status && "status=" + enc(a.status)].filter(Boolean).join("&");
  const path = `${base}/actions/${a.workflow_id ? "workflows/" + enc(a.workflow_id) + "/" : ""}runs${q ? "?" + q : ""}`;
  return (await pages(a.token, path, { limit: lim(a, 15, 100), key: "workflow_runs" })).map((x) => ({
    id: x.id, name: x.name, status: x.status, conclusion: x.conclusion, branch: x.head_branch, event: x.event, sha: c7(x.head_sha), actor: x.triggering_actor?.login, attempt: x.run_attempt, created: x.created_at, url: x.html_url,
  }));
});
def("gh_get_run", "Bitta run tafsiloti va uning job'lari (qaysi qadam yiqilgani bilan)", { owner: P.owner, repo: P.repo, run_id: N("Run ID") }, ["owner", "repo", "run_id"], R, async (a) => {
  const { base } = rp(a);
  const id = parseInt(a.run_id);
  const [run, jobs] = await Promise.all([gh(a.token, "GET", `${base}/actions/runs/${id}`), pages(a.token, `${base}/actions/runs/${id}/jobs`, { limit: 100, key: "jobs" })]);
  const d = must(run, a.token);
  return {
    id: d.id, name: d.name, status: d.status, conclusion: d.conclusion, branch: d.head_branch, sha: c7(d.head_sha), event: d.event, message: first(d.head_commit?.message), url: d.html_url,
    jobs: jobs.map((j) => ({ id: j.id, name: j.name, status: j.status, conclusion: j.conclusion, failed_steps: (j.steps || []).filter((s) => s.conclusion === "failure").map((s) => s.name) })),
  };
});
def("gh_get_job_logs", "Job logi (oxirgi qismi, odatda xato shu yerda bo'ladi). GitHub talabi: token majburiy", {
  owner: P.owner, repo: P.repo, job_id: N("Job ID (gh_get_run dan)"), tail_chars: N("Logning oxirgi nechta belgisi (default 12000, eng ko'pi 80000)"),
}, ["owner", "repo", "job_id"], RA, async (a) => {
  const { base } = rp(a);
  const x = await gh(a.token, "GET", `${base}/actions/jobs/${parseInt(a.job_id)}/logs`, undefined, { text: true });
  const txt = String(must(x, a.token));
  const n = Math.min(a.tail_chars || 12000, 80000);
  return new Txt(txt.length > n ? `...(boshi qirqildi, jami ${txt.length} belgi)\n` + txt.slice(-n) : txt, true);
});
def("gh_list_artifacts", "Actions artifact'lari (build natijalari). Yuklab olish uchun token kerak", { owner: P.owner, repo: P.repo, run_id: N("Faqat shu run (ixtiyoriy)"), limit: P.limit }, ["owner", "repo"], R, async (a) => {
  const { base } = rp(a);
  const path = a.run_id ? `${base}/actions/runs/${parseInt(a.run_id)}/artifacts` : `${base}/actions/artifacts`;
  return (await pages(a.token, path, { limit: lim(a, 20, 100), key: "artifacts" })).map((x) => ({
    id: x.id, name: x.name, size_mb: Math.round(x.size_in_bytes / 1048576 * 10) / 10, expired: x.expired, created: d10(x.created_at), download_api: x.archive_download_url,
  }));
});
def("gh_list_actions_config", "Actions secret nomlari va variable'lari (secret QIYMATI hech qachon ko'rinmaydi)", { owner: P.owner, repo: P.repo }, ["owner", "repo"], RA, async (a) => {
  const { base } = rp(a);
  const [s, v] = await Promise.allSettled([pages(a.token, `${base}/actions/secrets`, { limit: 100, key: "secrets" }), pages(a.token, `${base}/actions/variables`, { limit: 100, key: "variables" })]);
  return {
    secrets: s.status === "fulfilled" ? s.value.map((x) => ({ name: x.name, updated: d10(x.updated_at) })) : `xato: ${s.reason.message}`,
    variables: v.status === "fulfilled" ? v.value.map((x) => ({ name: x.name, value: x.value, updated: d10(x.updated_at) })) : `xato: ${v.reason.message}`,
  };
});

// ═════════════ gist, bildirishnoma, hamkorlar, trafik ═════════════
def("gh_list_gists", "Gist'lar ro'yxati (username bo'sh + token = o'zingiznikilar)", { username: S("GitHub login (ixtiyoriy)"), limit: P.limit }, [], R, async (a) => {
  const path = a.username ? `/users/${nm(a.username, "username")}/gists` : "/gists";
  if (!a.username && !a.token) throw new Error("username yoki token bering");
  return (await pages(a.token, path, { limit: lim(a, 30, 100) })).map((x) => ({ id: x.id, description: trunc(x.description, 80), public: x.public, files: Object.keys(x.files), updated: d10(x.updated_at), url: x.html_url }));
});
def("gh_get_gist", "Gist fayllarini o'qish", { gist_id: S("Gist ID") }, ["gist_id"], R, async (a) => {
  const d = must(await gh(a.token, "GET", `/gists/${nm(a.gist_id, "gist_id")}`), a.token);
  const parts = Object.values(d.files).map((f) => `===== ${f.filename} (${f.size} bytes) =====\n${trunc(f.content, 20000)}`);
  return new Txt(`# gist ${d.id} | ${d.public ? "public" : "secret"} | ${d.description || ""}\n\n${parts.join("\n\n")}`, true);
});
def("gh_list_notifications", "Sizning GitHub bildirishnomalaringiz", { all: B("O'qilganlari ham"), participating: B("Faqat sizga tegishlilari"), limit: P.limit }, [], RA, async (a) => {
  const items = await pages(a.token, `/notifications?all=${!!a.all}&participating=${!!a.participating}`, { limit: lim(a, 30, 100) });
  return items.map((x) => ({ id: x.id, reason: x.reason, repo: x.repository.full_name, title: x.subject.title, type: x.subject.type, unread: x.unread, updated: x.updated_at }));
});
def("gh_list_collaborators", "Repo hamkorlari va ularning huquqlari (admin huquqi kerak)", { owner: P.owner, repo: P.repo }, ["owner", "repo"], RA, async (a) => {
  const { base } = rp(a);
  return (await pages(a.token, `${base}/collaborators`, { limit: 100 })).map((x) => ({ login: x.login, role: x.role_name, admin: x.permissions?.admin, push: x.permissions?.push }));
});
def("gh_traffic", "Repo trafigi (ko'rishlar, clone'lar, mashhur sahifalar, manbalar): oxirgi 14 kun. Push huquqi kerak", {
  owner: P.owner, repo: P.repo, kind: S("views, clones, paths yoki referrers (default views)"),
}, ["owner", "repo"], RA, async (a) => {
  const { base } = rp(a);
  const map = { views: "views", clones: "clones", paths: "popular/paths", referrers: "popular/referrers" };
  const k = map[a.kind || "views"];
  if (!k) throw new Error("kind: views, clones, paths yoki referrers");
  return must(await gh(a.token, "GET", `${base}/traffic/${k}`), a.token);
});
