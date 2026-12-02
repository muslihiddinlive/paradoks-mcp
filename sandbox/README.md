# paradoks-sandbox

Bu repo paradoks-mcp connector uchun avtomatik yaratilgan: GitHub Actions runner'ida (Linux, Android emulyator, Windows)
vaqtinchalik sandbox ochadi. Ilovalarni o'rnatish, ishga tushirish va ekran orqali sinash uchun.

- `agent.py`: runner ichidagi boshqaruv agenti (kalit bilan himoyalangan)
- `start.sh`: agent va Cloudflare tunnel'ni ishga tushiradi
- `.github/workflows/sandbox.yml`: sessiyani ishga tushiruvchi workflow (`workflow_dispatch`)

Diqqat: public repoda workflow loglari hammaga ko'rinadi. Maxfiy narsalarni sandbox'ga yozmang.
Faqat o'zingizning loyihalaringizni sinash uchun ishlating.
