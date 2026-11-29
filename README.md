# paradoks-mcp

Claude uchun MCP server (160+ tool, shundan 81 tasi GitHub): Telegram, GitHub, Cloudflare, Netlify, Render, YouTube, Google Drive, Google Sheets.
Tokenlar har tool chaqiruvida beriladi, serverda SAQLANMAYDI va log qilinmaydi.

## Fayllar
- `mcp.mjs`: sayt (`/`), MCP server (`/mcp`), Telegram/Cloudflare/Netlify/Render/Google tool'lari
- `lib/github.mjs`: GitHub kirish nuqtasi (token tekshiruvi, maskalash, javob hajmi)
- `lib/gh-core.mjs`: so'rov qatlami, xatolar, glob filtr, tool ro'yxatdoshi
- `lib/gh-read.mjs`: o'qish tool'lari (token ixtiyoriy)
- `lib/gh-write.mjs`: yozish tool'lari (token majburiy)
- `lib/gh-zip.mjs`: tokensiz clone uchun ZIP o'quvchi
- `netlify.toml`: `[functions] directory = "."` va `publish = "public"`

## Deploy
Repo'ga push qiling, Netlify oʻzi deploy qiladi (Build command boʻsh; Publish directory `public`, `netlify.toml` da belgilangan).
Claude'da connector manzili: `https://SAYT.netlify.app/mcp`

## Tokenlar
- Telegram: BotFather bot tokeni
- GitHub: public repolarni O'QISH uchun token KERAK EMAS. Private repo va yozish uchun fine-grained token (Contents: Read and write; issue/PR/Actions uchun mos ruxsatlar)
- Cloudflare: API Token (Workers Scripts: Edit)
- Netlify: Personal access token
- Render: API key
- YouTube qidiruv (yt_search, yt_get_video, yt_get_channel, yt_channel_latest, yt_list_playlist_items, yt_list_comments): oddiy YouTube Data API key (Google Cloud Console → Credentials), OAuth shart emas.
- YouTube kanal boshqaruvi / Google Drive / Google Sheets: Google OAuth access token (masalan OAuth Playground orqali, scope: youtube.force-ssl, drive, spreadsheets). Taxminan 1 soatga yaroqli, saqlanmaydi.

## GitHub imkoniyatlari (81 tool)
- **Tokensiz (public repo):** `gh_clone` (butun repo matn ko'rinishida, `offset` bilan qismlab), `gh_get_tree`, `gh_grep`, `gh_get_file`, `gh_search_repos`, `gh_list_commits`, `gh_get_commit`, `gh_compare`, issue/PR/release/workflow o'qish. Tokensiz rejimda `gh_clone`/`gh_get_tree`/`gh_grep` ZIP orqali, `gh_get_file` raw orqali ishlaydi: GitHub API limiti (60/soat) sarflanmaydi. ZIP chegarasi 40 MB.
- **Tokenli o'qish:** private repolar, `gh_list_repos` (visibility, sahifalash, nom bo'yicha filtr), `gh_search_code`, Actions loglari, bildirishnomalar, trafik, secret nomlari.
- **Yozish:** `gh_push_files` (matn + base64 binary, o'chirish, yangi branch, executable bit, bitta commit), `gh_move_files`, branch/tag/release, PR (ochish, review, merge), issue, label, fork, repo sozlamalari, workflow ishga tushirish, gist.
- **Universal:** `gh_api` (REST) va `gh_graphql`.

## Xavfsizlik
O'chirish (DELETE) va pullik amallar `confirm: true` talab qiladi. GitHub'da bunga repo/branch/release/gist o'chirish, PR merge, hamkor qo'shish/olib tashlash, reponi public qilish/arxivlash/nomini o'zgartirish va xavfli GraphQL mutatsiyalari kiradi. `gh_delete_repo` qo'shimcha ravishda repo nomini (`confirm_name`) ham talab qiladi.
Barcha GitHub tool'larida `readOnlyHint`/`destructiveHint` belgilari bor.
Ishlatib bo'lgach tokenlarni revoke qiling.

## Ma'lum chegaralar
- Netlify'ga API orqali faqat statik fayllar deploy qilinadi. Netlify Functions uchun GitHub repo orqali deploy qiling.
- Binary fayllar: GitHub'da `gh_push_files`/`gh_put_file` `encoding: "base64"` bilan yuboradi; Netlify/Cloudflare tool'larida hali faqat matn.
- GitHub Actions secret'larini o'rnatish (shifrlash kerak) hozircha yo'q; `gh_set_variable` oddiy variable'lar uchun.
- Render servis yaratish tanasi plan/runtime'ga qarab farq qilishi mumkin: xato chiqsa `extra` yoki `rd_api` ishlating.
