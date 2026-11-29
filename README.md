# paradoks-mcp

Claude uchun MCP server (220+ tool, shundan 94 tasi GitHub): Telegram, GitHub, Cloudflare (Workers, KV, D1, R2, DNS, Pages), Netlify, Render, UptimeRobot, AI (Groq, Gemini, OpenRouter, Pollinations), YouTube, Google Drive, Google Sheets.
Tokenlar har tool chaqiruvida beriladi, serverda SAQLANMAYDI va log qilinmaydi.

## Fayllar
- `mcp.mjs`: MCP server (`/mcp`) va sayt (`/`): yo'naltirish, chegaralar, annotatsiyalar
- `lib/github.mjs`: GitHub kirish nuqtasi (token tekshiruvi, maskalash, javob hajmi)
- `lib/gh-core.mjs`: so'rov qatlami, xatolar, glob filtr, tool ro'yxatdoshi
- `lib/gh-read.mjs`: o'qish tool'lari (token ixtiyoriy)
- `lib/gh-write.mjs`: yozish tool'lari (token majburiy)
- `lib/gh-more.mjs`: qo'shimcha GitHub tool'lari (overview, diagnose, himoya, Pages, webhook, secret'lar)
- `lib/gh-secret.mjs`, `lib/vendor/`: Actions secret shifrlash (libsodium bilan mos; kutubxonalar loyiha ichida, `lib/vendor/NOTICE.md`)
- `lib/gh-zip.mjs`: tokensiz clone uchun ZIP o'quvchi
- `lib/telegram.mjs`: Telegram tool'lari (fayl yuklash/yuborish, sticker paketlar)
- `lib/platforms.mjs`: Cloudflare Workers, Netlify, Render, YouTube, Drive, Sheets
- `lib/extra.mjs`: Cloudflare KV/D1/R2/DNS/Pages/cron, UptimeRobot, AI, `rd_diagnose`
- `lib/limits.mjs`: so'rovlar chegarasi
- `test/`: testlar (`npm test`)
- `netlify.toml`: `[functions] directory = "."` va `publish = "public"`

## Deploy
Repo'ga push qiling, Netlify oʻzi deploy qiladi (Build command boʻsh; Publish directory `public`, `netlify.toml` da belgilangan).
Claude'da connector manzili: `https://SAYT.netlify.app/mcp`

## Tokenlar
- Telegram: BotFather bot tokeni
- GitHub: public repolarni O'QISH uchun token KERAK EMAS. Private repo va yozish uchun fine-grained token (Contents: Read and write; issue/PR/Actions uchun mos ruxsatlar)
- Cloudflare: API Token (Workers Scripts: Edit; KV, D1, DNS, Pages uchun mos ruxsatlar)
- UptimeRobot: API key (My Settings > API Settings)
- AI: Groq (`gsk_...`), OpenRouter (`sk-or-...`) va Gemini (AI Studio) kalitlari; Pollinations kalitsiz
- Netlify: Personal access token
- Render: API key
- YouTube qidiruv (yt_search, yt_get_video, yt_get_channel, yt_channel_latest, yt_list_playlist_items, yt_list_comments): oddiy YouTube Data API key (Google Cloud Console → Credentials), OAuth shart emas.
- YouTube kanal boshqaruvi / Google Drive / Google Sheets: Google OAuth access token (masalan OAuth Playground orqali, scope: youtube.force-ssl, drive, spreadsheets). Taxminan 1 soatga yaroqli, saqlanmaydi.

## GitHub imkoniyatlari (81 tool)
- **Tokensiz (public repo):** `gh_clone` (butun repo matn ko'rinishida, `offset` bilan qismlab), `gh_get_tree`, `gh_grep`, `gh_get_file`, `gh_search_repos`, `gh_list_commits`, `gh_get_commit`, `gh_compare`, issue/PR/release/workflow o'qish. Tokensiz rejimda `gh_clone`/`gh_get_tree`/`gh_grep` ZIP orqali, `gh_get_file` raw orqali ishlaydi: GitHub API limiti (60/soat) sarflanmaydi. ZIP chegarasi 40 MB.
- **Tokenli o'qish:** private repolar, `gh_list_repos` (visibility, sahifalash, nom bo'yicha filtr), `gh_search_code`, Actions loglari, bildirishnomalar, trafik, secret nomlari.
- **Yozish:** `gh_push_files` (matn + base64 binary, o'chirish, yangi branch, executable bit, bitta commit), `gh_move_files`, branch/tag/release, PR (ochish, review, merge), issue, label, fork, repo sozlamalari, workflow ishga tushirish, gist.
- **Universal:** `gh_api` (REST) va `gh_graphql`.

## Boshqa yangi imkoniyatlar
- **GitHub (qo'shimcha):** `gh_repo_overview` (repo haqida bitta javobda hammasi), `gh_diagnose_run` (yiqilgan Actions run tashxisi), branch himoyasi, Pages, webhook'lar, xavfsizlik ogohlantirishlari, release'ga fayl yuklash, `gh_set_secret` (qiymat shifrlanib yuboriladi).
- **Telegram:** `send_file` va `download_file` (fayl mazmunini to'g'ridan-to'g'ri), sticker paketlar (`create_sticker_set_upload`, `add_sticker_file_to_set`, `get_sticker_set` va boshqalar).
- **Cloudflare:** KV, D1 (SQL), R2 bucket'lar, DNS, Pages, Worker cron jadvallari.
- **UptimeRobot:** monitor yaratish, to'xtatish, ro'yxat.
- **AI:** `ai_groq_chat`, `ai_gemini_chat`, `ai_openrouter_chat`, `ai_list_models`, kalitsiz `ai_pollinations_image` va `ai_pollinations_text`.
- **Render:** `rd_diagnose`: holat, deploy'lar, log oxiri va crash-loop belgilari.

## So'rovlar chegarasi
Upstream API limitlariga urilmaslik va serverni suiiste'moldan saqlash uchun har bir kalit (token barmoq izi, tokensiz bo'lsa IP) uchun o'rtacha chegara bor: daqiqasiga 60 va soatiga 1000 "birlik". Oddiy tool 1 birlik, og'irlari (`gh_clone`, `gh_grep`, AI tool'lari va h.k.) 2-5 birlik sarflaydi. Chegara oshsa tool xabar bilan qaytadi va necha soniyadan keyin urinib ko'rish aytiladi. GitHub javoblari 30 soniya xotirada saqlanadi va API limiti tugab borayotganda keraksiz so'rov yuborilmaydi.
Hisob odatda har bir server nusxasi uchun alohida yuritiladi. Hamma nusxalar uchun umumiy hisob kerak bo'lsa, Netlify'da `UPSTASH_REDIS_REST_URL` va `UPSTASH_REDIS_REST_TOKEN` (Upstash Redis, bepul reja yetadi) o'rnating.

## Xavfsizlik
O'chirish (DELETE) va pullik amallar `confirm: true` talab qiladi. Telegram'da `delete*`, `ban*`, `kick*`, `leaveChat`, `restrict*`, `promote*` metodlari, Cloudflare'da KV/DNS o'chirish va xavfli D1 SQL (`DROP`, `DELETE`, `UPDATE`, `ALTER`, `TRUNCATE`) ham shunday. GitHub'da bunga repo/branch/release/gist o'chirish, PR merge, hamkor qo'shish/olib tashlash, reponi public qilish/arxivlash/nomini o'zgartirish va xavfli GraphQL mutatsiyalari kiradi. `gh_delete_repo` qo'shimcha ravishda repo nomini (`confirm_name`) ham talab qiladi.
Barcha tool'larda `readOnlyHint`/`destructiveHint` belgilari bor. Xato matnlarida ham token maskalanadi.
Ishlatib bo'lgach tokenlarni revoke qiling.

## Ma'lum chegaralar
- Netlify'ga API orqali faqat statik fayllar deploy qilinadi. Netlify Functions uchun GitHub repo orqali deploy qiling.
- Binary fayllar: GitHub'da `gh_push_files`/`gh_put_file` `encoding: "base64"` bilan yuboradi; Netlify/Cloudflare tool'larida hali faqat matn.
- R2 obyektlarini (fayllarni) boshqarish yo'q: faqat bucket'lar (obyektlar S3 API orqali).
- Telegram fayl yuklash va `gh_upload_release_asset` (`content` bilan) ~4.5 MB gacha; `from_url` 25 MB gacha, faqat github.com manzillaridan.
- Tokensiz clone ZIP chegarasi 40 MB.
- Pollinations va Groq/Gemini/OpenRouter modellari tez-tez o'zgaradi: `ai_list_models` bilan joriy nomlarni ko'ring.
- Render servis yaratish tanasi plan/runtime'ga qarab farq qilishi mumkin: xato chiqsa `extra` yoki `rd_api` ishlating.
