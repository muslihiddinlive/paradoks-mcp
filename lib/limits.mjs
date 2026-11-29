// So'rovlar chegarasi: upstream (GitHub va boshqa API) limitlariga urilmaslik va serverni suiiste'moldan saqlash uchun.
// Hisob kalit bo'yicha yuritiladi: token barmoq izi (yoki tokensiz bo'lsa IP). Oyna: daqiqa va soat.
// Standart: Netlify xotirasida (har instance uchun alohida). Umumiy hisob uchun ixtiyoriy: Upstash Redis (REST).

const env = (k) => globalThis.Netlify?.env?.get?.(k) ?? globalThis.process?.env?.[k];

const TIERS = {
  std: { min: 60, hour: 1000 },
  plus: { min: 1000, hour: 30000 },
};

// og'ir tool'lar ko'proq "birlik" sarflaydi (default 1)
const COSTS = {
  gh_clone: 5, gh_grep: 5, gh_repo_overview: 5, gh_diagnose_run: 3, gh_get_tree: 3, gh_get_files: 2, gh_push_files: 3, gh_move_files: 3,
  gh_list_repos: 2, gh_search_repos: 2, gh_search_code: 2, gh_search_issues: 2, gh_upload_release_asset: 3, gh_api: 2, gh_graphql: 2,
  rd_diagnose: 3, cf_d1_query: 2, download_file: 2, send_file: 2, create_sticker_set_upload: 3,
  ai_groq_chat: 3, ai_openrouter_chat: 3, ai_gemini_chat: 3, ai_pollinations_text: 2,
};
export const costOf = (name) => COSTS[name] || 1;

function safeEq(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

export function tierOf(request, url) {
  const keys = String(env("PG_KEYS") || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!keys.length) return "std";
  const given = request.headers.get("x-pg-key") || url.searchParams.get("pg") || "";
  if (!given) return "std";
  let hit = false;
  for (const k of keys) if (safeEq(given, k)) hit = true;
  return hit ? "plus" : "std";
}

async function fingerprint(args) {
  const a = args || {};
  const cand = [a.token, a.api_key, a.key].find((v) => typeof v === "string" && v.length >= 10);
  if (!cand) return null;
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cand)));
  return "k:" + Array.from(buf.slice(0, 8), (x) => x.toString(16).padStart(2, "0")).join("");
}
function clientIp(request) {
  return request.headers.get("x-nf-client-connection-ip") || (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
}

const mem = new Map();
async function bump(key, cost, ttl) {
  const up = env("UPSTASH_REDIS_REST_URL"), tk = env("UPSTASH_REDIS_REST_TOKEN");
  if (up && tk) {
    try {
      const res = await fetch(String(up).replace(/\/$/, "") + "/pipeline", {
        method: "POST", headers: { authorization: "Bearer " + tk, "content-type": "application/json" },
        body: JSON.stringify([["INCRBY", key, String(cost)], ["EXPIRE", key, String(ttl)]]), signal: AbortSignal.timeout(1500),
      });
      const j = await res.json();
      const n = Number(j?.[0]?.result);
      if (res.ok && Number.isFinite(n)) return n;
    } catch { /* Redis ishlamasa xotiraga o'tamiz (fail-open) */ }
  }
  const now = Date.now();
  let e = mem.get(key);
  if (!e || e.exp < now) { e = { n: 0, exp: now + ttl * 1000 }; mem.set(key, e); }
  e.n += cost;
  if (mem.size > 5000) for (const [k, v] of mem) if (v.exp < now) mem.delete(k);
  return e.n;
}
export function resetLimits() { mem.clear(); }

// { ok:true, tier } yoki { ok:false, message, retry }
export async function checkLimit({ request, url, name, args }) {
  const tier = tierOf(request, url);
  const lim = TIERS[tier];
  const cost = costOf(name);
  const id = (await fingerprint(args)) || "ip:" + clientIp(request);
  const now = Date.now();
  const mBucket = Math.floor(now / 60000), hBucket = Math.floor(now / 3600000);
  const m = await bump(`rl:${tier}:${id}:m:${mBucket}`, cost, 90);
  if (m > lim.min) {
    const retry = 60 - Math.floor((now / 1000) % 60);
    return { ok: false, retry, message: `So'rovlar chegarasi oshdi (daqiqasiga ${lim.min} birlik). ${retry} soniyadan keyin qayta urinib ko'ring.` };
  }
  const h = await bump(`rl:${tier}:${id}:h:${hBucket}`, cost, 3700);
  if (h > lim.hour) {
    const retry = 3600 - Math.floor((now / 1000) % 3600);
    return { ok: false, retry, message: `So'rovlar chegarasi oshdi (soatiga ${lim.hour} birlik). Taxminan ${Math.ceil(retry / 60)} daqiqadan keyin qayta urinib ko'ring.` };
  }
  return { ok: true, tier };
}
