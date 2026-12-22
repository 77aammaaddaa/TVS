# TVS — تكنو فيجن سوليوشنز

## محتويات المستودع

| المسار | هو إيه | بيتنشر فين |
|---|---|---|
| `index.html` · `privacy.html` · `404.html` · `assets/` | موقع الشركة، صفحة واحدة بالمتجر | GitHub Pages |
| `backend/` | مصدر الصفحة والأسعار المحفوظة، وكود ربط Google Sheets ([الخطوات](backend/README.md)) | مش بيتنشر |
| `tvs.page/` | تحويل من الرابط القديم للصفحة الرئيسية | GitHub Pages |
| `corebalance-os/` | تطبيق CoreBalance OS (React + Vite) | Vercel (مشروع `cb`) |
| `Kleiv8/` | منيو KLEIV 8 الرقمي (Astro) | معمول لـ Cloudflare Pages |
| `tools/` · `tests/` | أداة مساعدة لتتبع الأخطاء (Python) واختبارها | — |

مشاريع إيكو فين القديمة اتنقلت لأرشيف المشاريع الخاص.

`index.html` بيتولد من `backend/page.html`. عدّل المصدر وشغّل `node backend/build.cjs`.
