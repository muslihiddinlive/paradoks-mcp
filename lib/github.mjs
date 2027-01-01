// GitHub moduli: kirish nuqtasi. Tool'lar gh-read.mjs va gh-write.mjs da ro'yxatdan o'tadi.
import "./gh-read.mjs";
import "./gh-write.mjs";
import "./gh-more.mjs";
import "./gh-edit.mjs";
import { TOOLS, RUN, GH_TOKEN_RE, MAX_OUT, BIG_OUT, Txt } from "./gh-core.mjs";

export { TOOLS as GH_TOOLS };

export async function runGithub(name, args = {}) {
  const h = RUN.get(name);
  if (!h) throw new Error("Noma'lum tool: " + name);
  const token = args.token || undefined;
  if (token && !GH_TOKEN_RE.test(token)) throw new Error("GitHub token noto'g'ri formatda (ghp_... yoki github_pat_...)");
  if (!token && h.opt.t === "req") throw new Error("Bu tool uchun GitHub token kerak");

  const mask = (x) => (token ? String(x).split(token).join("***") : String(x));
  let res;
  try {
    res = await h.run({ ...args, token });
  } catch (e) {
    return { content: [{ type: "text", text: mask(e.message || e) }], isError: true };
  }
  const isTxt = res instanceof Txt;
  let out = isTxt ? res.text : JSON.stringify(res === undefined ? null : res, null, 1);
  out = mask(out);
  const cap = isTxt && res.big ? BIG_OUT : MAX_OUT;
  if (out.length > cap) out = out.slice(0, cap) + "\n...(qirqildi)";
  return { content: [{ type: "text", text: out }] };
}
