// Faylni to'liq qayta yubormasdan tahrirlash: aniq matnni topib almashtiradi va bitta commit qiladi.
import { S, A, P, RAW, enc, cp, cleanPath, rp, gh, must, repoInfo, rawGet, tryText, def, W } from "./gh-core.mjs";

export function applyEdits(source, edits) {
  if (!Array.isArray(edits) || !edits.length) throw new Error("edits bo'sh");
  const crlf = source.includes("\r\n");
  let text = source;
  const lines = [];
  edits.forEach((e, i) => {
    let from = String(e?.old_text ?? "");
    let to = String(e?.new_text ?? "");
    if (!from) throw new Error(`${i + 1}-tahrir: old_text bo'sh`);
    if (crlf && !text.includes(from)) {
      from = from.replace(/\r?\n/g, "\r\n");
      to = to.replace(/\r?\n/g, "\r\n");
    }
    const at = text.indexOf(from);
    if (at < 0) throw new Error(`${i + 1}-tahrir: old_text topilmadi. Hech narsa o'zgartirilmadi`);
    if (text.indexOf(from, at + 1) >= 0) throw new Error(`${i + 1}-tahrir: old_text bir necha joyda bor, atrofidagi satrlarni ham qo'shing. Hech narsa o'zgartirilmadi`);
    lines.push(text.slice(0, at).split("\n").length);
    text = text.slice(0, at) + to + text.slice(at + from.length);
  });
  return { text, lines };
}

def("gh_edit_file",
  "Fayldagi aniq matn bo'laklarini almashtirib commit qiladi (butun faylni yuborish shart emas, katta fayllar uchun). Har bir old_text faylda AYNAN bir marta uchrashi kerak; bittasi xato bo'lsa hech narsa yozilmaydi",
  {
    owner: P.owner, repo: P.repo, path: P.path, branch: P.branch, message: P.message,
    edits: A("Ketma-ket qo'llanadigan almashtirishlar", {
      type: "object",
      properties: { old_text: S("Fayldagi aniq matn (bo'shliqlar bilan)"), new_text: S("Yangi matn (bo'sh = o'chirish)") },
      required: ["old_text", "new_text"],
    }),
  }, ["owner", "repo", "path", "edits"], W, async (a) => {
    const tk = a.token, { o, r, base } = rp(a);
    const path = cleanPath(a.path);
    const branch = a.branch || (await repoInfo(tk, o, r)).default_branch;
    const head = must(await gh(tk, "GET", `${base}/git/ref/heads/${cp(branch)}`, undefined, { nocache: true }), tk).object.sha;

    const slash = path.lastIndexOf("/");
    const dir = slash < 0 ? "" : path.slice(0, slash);
    const name = path.slice(slash + 1);
    const listing = must(await gh(tk, "GET", `${base}/git/trees/${head}${dir ? ":" + cp(dir) : ""}`), tk);
    const entry = (listing.tree || []).find((x) => x.path === name && x.type === "blob");
    if (!entry) throw new Error("Fayl topilmadi: " + path);
    if (entry.mode === "120000") throw new Error("Symlink tahrirlanmaydi");

    const raw = await rawGet(tk, `${RAW}/${enc(o)}/${enc(r)}/${head}/${cp(path)}`);
    if (!raw.ok) throw new Error(`Faylni o'qib bo'lmadi (${raw.status})`);
    const decoded = tryText(raw.bytes);
    if (decoded === null) throw new Error("Bu matnli (UTF-8) fayl emas");
    const bom = raw.bytes[0] === 0xef && raw.bytes[1] === 0xbb && raw.bytes[2] === 0xbf ? "\uFEFF" : "";

    const { text, lines } = applyEdits(decoded, a.edits);
    if (text === decoded) throw new Error("O'zgarish yo'q");

    const blob = must(await gh(tk, "POST", `${base}/git/blobs`, { content: bom + text, encoding: "utf-8" }), tk);
    const parent = must(await gh(tk, "GET", `${base}/git/commits/${head}`), tk);
    const tree = must(await gh(tk, "POST", `${base}/git/trees`, { base_tree: parent.tree.sha, tree: [{ path, mode: entry.mode, type: "blob", sha: blob.sha }] }), tk);
    const commit = must(await gh(tk, "POST", `${base}/git/commits`, { message: a.message || `Edit ${path}`, tree: tree.sha, parents: [head] }), tk);
    // force: false - branch orada o'zgargan bo'lsa GitHub rad etadi
    must(await gh(tk, "PATCH", `${base}/git/refs/heads/${cp(branch)}`, { sha: commit.sha, force: false }), tk);
    return { path, branch, commit: commit.sha, edited_lines: lines, url: commit.html_url };
  });
