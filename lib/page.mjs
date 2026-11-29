export const PAGE = `<!DOCTYPE html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Paradoks MCP</title>
<meta name="description" content="Claude chatidan Telegram bot orqali xabar yuborish, tahrirlash va guruhlarni boshqarish uchun MCP connector.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;800&family=IBM+Plex+Sans:wght@400;500&family=IBM+Plex+Mono:wght@500&display=swap" rel="stylesheet">
<style>
:root{
  --paper:#EEF3F7; --card:#FFFFFF; --ink:#10202E; --muted:#51657A;
  --line:#CBD8E3; --accent:#1B7FB8; --accent-ink:#FFFFFF; --warn-bg:#FBF0D3; --warn-ink:#5A4300;
  color-scheme: light;
}
@media (prefers-color-scheme: dark){
  :root{--paper:#0E1822; --card:#15242F; --ink:#E6EEF5; --muted:#93A8BA; --line:#27394A;
    --accent:#4FB3E8; --accent-ink:#06121B; --warn-bg:#3A2F10; --warn-ink:#F3DFA5; color-scheme: dark;}
}
*{box-sizing:border-box}
html{scroll-padding-top:16px}
body{margin:0;background:var(--paper);color:var(--ink);font:400 17px/1.6 "IBM Plex Sans",system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:56px 20px 72px}
h1,h2{font-family:"Bricolage Grotesque","IBM Plex Sans",system-ui,sans-serif;line-height:1.08;letter-spacing:-.02em;margin:0}
h1{font-weight:800;font-size:clamp(2.2rem,7vw,3.4rem)}
h2{font-weight:600;font-size:1.5rem;margin-bottom:14px}
.lead{color:var(--muted);max-width:56ch;margin:16px 0 28px}
.urlbox{display:flex;gap:8px;background:var(--card);border:2px solid var(--ink);border-radius:12px;padding:8px 8px 8px 16px;align-items:center}
.urlbox code{flex:1;min-width:0;overflow-x:auto;white-space:nowrap;font:500 .95rem "IBM Plex Mono",ui-monospace,monospace;scrollbar-width:none}
button{font:500 1rem "IBM Plex Sans",system-ui,sans-serif;background:var(--accent);color:var(--accent-ink);border:0;border-radius:8px;padding:10px 18px;cursor:pointer}
button:focus-visible,a:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.hint{font-size:.9rem;color:var(--muted);margin:10px 2px 0}
section{margin-top:56px}
ol{list-style:none;margin:0;padding:0;counter-reset:s}
ol li{counter-increment:s;position:relative;padding:0 0 28px 56px;border-left:2px solid var(--line);margin-left:18px}
ol li:last-child{border-color:transparent;padding-bottom:0}
ol li::before{content:counter(s);position:absolute;left:-19px;top:-2px;width:36px;height:36px;border-radius:50%;background:var(--ink);color:var(--paper);display:grid;place-items:center;font:600 1rem "Bricolage Grotesque",sans-serif}
ol h3{margin:0 0 4px;font-size:1.1rem}
ol p{margin:0;color:var(--muted)}
.ex{margin-top:10px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;font:500 .92rem/1.5 "IBM Plex Mono",monospace;overflow-wrap:anywhere}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.chips li{background:var(--card);border:1px solid var(--line);border-radius:999px;padding:4px 14px;font:500 .88rem "IBM Plex Mono",monospace}
.warn{background:var(--warn-bg);color:var(--warn-ink);border-radius:12px;padding:20px 22px}
.warn h2{font-size:1.2rem;margin-bottom:8px}
.warn ul{margin:0;padding-left:20px}
.warn li+li{margin-top:6px}
footer{margin-top:56px;color:var(--muted);font-size:.9rem}
footer a{color:var(--accent)}
@media (prefers-reduced-motion:no-preference){button{transition:transform .1s}button:active{transform:scale(.97)}}
</style>
</head>
<body>
<main>
  <h1>Claude’ni Telegram, GitHub va hostinglarga ulang</h1>
  <p class="lead">Telegram botingizni Claude’ga ulang. Keyin chatda “guruhga bugungi hisobotni yubor” desangiz bo‘ldi: Claude xabarni o‘zi yuboradi, tahrirlaydi yoki o‘chiradi.</p>

  <div class="urlbox">
    <code id="url">/mcp</code>
    <button id="copy" type="button">Nusxalash</button>
  </div>
  <p class="hint">Bu connector manzili. Quyidagi 3 qadamda Claude’ga qo‘shasiz.</p>

  <section>
    <h2>Ulash</h2>
    <ol>
      <li>
        <h3>Bot yarating va tokenni oling</h3>
        <p>Telegram’da <b>@BotFather</b> ga o‘ting, <b>/newbot</b> yozing va ko‘rsatmalarga amal qiling. Oxirida token beradi.</p>
        <div class="ex">123456789:AAH-namuna-token-uzun-qator</div>
      </li>
      <li>
        <h3>Connector’ni qo‘shing</h3>
        <p>Claude ilovasida Sozlamalar → Connectors bo‘limida custom connector qo‘shing va yuqoridagi manzilni kiriting.</p>
      </li>
      <li>
        <h3>Tokenni chatda yuboring</h3>
        <p>Claude’ga tokenni yozing va nima qilishni ayting. Avval tekshirib ko‘ring:</p>
        <div class="ex">Shu bot tokenini get_me bilan tekshir: 123456789:AAH...</div>
      </li>
    </ol>
  </section>

  <section>
    <h2>Claude nima qila oladi</h2>
    <ul class="chips">
      <li>send_message</li><li>send_photo</li><li>send_document</li>
      <li>edit_message_text</li><li>delete_message</li><li>forward_message</li>
      <li>pin_chat_message</li><li>get_chat</li><li>get_chat_member</li>
      <li>ban_chat_member</li><li>get_updates</li><li>set_webhook</li>
      <li>call_api</li>
    </ul>
    <p class="hint">call_api orqali Telegram Bot API’ning istalgan metodini (so‘rovnoma, forum mavzusi va boshqalar) chaqirish mumkin.</p>
  </section>

  <section>
    <h2>GitHub ham ulangan</h2>
    <p class="lead" style="margin-top:0">Claude repolaringizni o‘qiydi, <b>public reponi tokensiz to‘liq clone qiladi</b> (ZIP orqali, API limitisiz), kod ichidan qidiradi (grep), commit, PR, issue va Actions bilan ishlaydi, bir nechta faylni (binary ham) bitta commit bilan push qiladi, fayl/papka ko‘chiradi, branch va release boshqaradi (94 ta GitHub tool). O‘qish uchun token faqat private repo uchun kerak; yozish uchun token majburiy.</p>
    <ol>
      <li>
        <h3>Token yarating</h3>
        <p>GitHub → Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b>. Faqat kerakli repoga ruxsat bering: <b>Contents: Read and write</b>, issue uchun <b>Issues: Read and write</b>.</p>
      </li>
      <li>
        <h3>Chatda yuboring</h3>
        <div class="ex">Shu token bilan gh_whoami ni ishlat: github_pat_...</div>
      </li>
    </ol>
    <ul class="chips" style="margin-top:18px">
      <li>gh_list_repos</li><li>gh_get_file</li><li>gh_put_file</li><li>gh_push_files</li>
      <li>gh_delete_file</li><li>gh_create_repo</li><li>gh_create_issue</li><li>gh_api</li>
    </ul>
  </section>

  <section>
    <h2>Cloudflare, Netlify, Render</h2>
    <p class="lead" style="margin-top:0">Claude yangi Worker yaratib deploy qiladi, Netlify’ga sayt chiqaradi, Render’da servislarni boshqaradi. Har platforma uchun o‘z tokeningiz kerak.</p>
    <ul class="chips">
      <li>cf_deploy_worker</li><li>cf_set_secret</li><li>cf_api</li>
      <li>nl_deploy_files</li><li>nl_rollback</li><li>nl_set_env</li>
      <li>rd_create_service</li><li>rd_deploy</li><li>rd_logs</li>
    </ul>
    <p class="hint">O‘chirish va pullik amallar oldidan Claude sizdan alohida tasdiq so‘raydi.</p>
  </section>

  <section>
    <h2>YouTube qidiruv</h2>
    <p class="lead" style="margin-top:0">Claude mavzu bo‘yicha video qidiradi, falon kanalning so‘nggi videolarini topadi, video/kanal ma’lumotini ko‘rsatadi. Oddiy YouTube Data API key yetarli — OAuth shart emas.</p>
    <ul class="chips">
      <li>yt_search</li><li>yt_get_video</li><li>yt_get_channel</li>
      <li>yt_channel_latest</li><li>yt_list_playlist_items</li><li>yt_list_comments</li>
    </ul>
    <p class="hint">Key’ni <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud Console</a>’da yaratasiz (YouTube Data API v3’ni yoqib, API key oling).</p>
  </section>

  <section>
    <h2>Kanal boshqaruvi, Drive, Sheets</h2>
    <p class="lead" style="margin-top:0">O‘z kanalingizga sharh yozish/video yangilash, Drive’da fayl yaratish, Sheets’dagi jadvalni o‘qish/yozish uchun Google OAuth access token kerak (scope: youtube.force-ssl, drive, spreadsheets).</p>
    <ul class="chips">
      <li>yt_update_video</li><li>yt_add_comment</li><li>yt_create_playlist</li>
      <li>drv_list_files</li><li>drv_create_text_file</li>
      <li>sh_get_values</li><li>sh_update_values</li><li>sh_append_values</li>
    </ul>
    <p class="hint">Token’ni <a href="https://developers.google.com/oauthplayground" target="_blank" rel="noopener">OAuth Playground</a>’da kerakli scope bilan olasiz (1 soatga yaroqli).</p>
  </section>

  <section class="warn">
    <h2>Token xavfsizligi</h2>
    <ul>
      <li>Token chat tarixida qoladi. Muhim botingizni emas, alohida bot oching.</li>
      <li>GitHub uchun faqat kerakli repoga ruxsat beradigan fine-grained token oling, hamma repoga emas.</li>
      <li>Server tokenni saqlamaydi va log’ga yozmaydi: u faqat Telegram’ga so‘rov yuborish uchun ishlatiladi.</li>
      <li>Ishlatib bo‘lgach, BotFather’da <b>/revoke</b> qiling, GitHub tokenini esa Settings’da o‘chiring.</li>
    </ul>
  </section>

</main>
<script>
document.getElementById('url').textContent = location.origin + '/mcp';
document.getElementById('copy').addEventListener('click', async function(){
  var b=this, t=document.getElementById('url').textContent;
  try{ await navigator.clipboard.writeText(t); b.textContent='Nusxalandi'; }
  catch(e){ b.textContent='Qo‘lda belgilang'; }
  setTimeout(function(){ b.textContent='Nusxalash'; }, 1800);
});
</script>
</body>
</html>
`;
