// node backend/build.cjs : writes index.html from backend/page.html + backend/catalog.json.
const fs = require('fs'), path = require('path');
const core = require('../assets/core.js');
const at = p => path.join(__dirname, p);
const items = core.cleanCatalog({ items: require('./catalog.json') });
const url = 'https://77aammaaddaa.github.io/TVS/';

const faq = [
  ['إزاي أطلب خدمة؟', 'اضغط «ضيف» قدام الخدمة، وبعدها «راجع الطلب». هتشوف الإجمالي، والزرار هيفتح واتساب برسالة فيها الطلب كله. اضغط إرسال وفريقنا يكمل معاك.'],
  ['بيتخصم مني فلوس على الموقع؟', 'لأ. الموقع مبيطلبش بيانات كارت ومفيهوش دفع. الطلب بيروح واتساب، والتفاصيل والسعر النهائي بيتأكدوا معاك قبل أي دفع.'],
  ['ينفع آخد خدمة واحدة بس؟', 'أيوه. كل خدمة لوحدها بسعرها، وتقدر تجمع أكتر من خدمة في نفس الطلب.'],
  ['يعني إيه شهري ومرة واحدة وبالقطعة؟', 'الشهري شغل مستمر وتختار مدته من شهر لتلاتة. المرة الواحدة مشروع بيتسلم ويخلص. وبالقطعة زي البوست أو الريلز، تختار العدد اللي محتاجه.'],
  ['خدمتي مش موجودة في القايمة؟', 'اكتبلنا محتاج إيه في آخر الصفحة، وهنرد عليك بالمناسب لشغلك.']
];
const ld = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': url + '#site', url, name: 'Techno Vision Solutions', alternateName: ['تكنو فيجن سوليوشنز', 'TVS'], inLanguage: 'ar-EG', publisher: { '@id': url + '#business' } },
    {
      '@type': 'ProfessionalService', '@id': url + '#business', name: 'Techno Vision Solutions', alternateName: 'تكنو فيجن سوليوشنز', url,
      logo: url + 'assets/icon-512.png', image: url + 'assets/og-image.png', telephone: '+201014878034', currenciesAccepted: 'EGP',
      description: 'تسويق إلكتروني، متاجر ومواقع، وأنظمة تنظيم الشغل من السويس.',
      address: { '@type': 'PostalAddress', addressLocality: 'السويس', addressCountry: 'EG' }, areaServed: ['EG', 'SA', 'AE'],
      sameAs: ['https://www.facebook.com/TVS.SUEZ'],
      hasOfferCatalog: {
        '@type': 'OfferCatalog', name: 'الخدمات والأسعار',
        itemListElement: items.map(x => ({ '@type': 'Offer', price: x.p, priceCurrency: 'EGP', itemOffered: { '@type': 'Service', name: x.n, description: x.d } }))
      }
    },
    { '@type': 'FAQPage', '@id': url + '#faq', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }
  ]
};
const ranges = { arabic: 'U+0600-06FF,U+0750-077F,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE70-FEFC', latin: 'U+0000-00FF,U+2000-200B,U+2012-206F,U+20AC,U+2212' };
const fonts = [400, 700, 900].flatMap(w => Object.keys(ranges).map(s =>
  `@font-face{font-family:Tajawal;font-weight:${w};font-display:swap;src:url(assets/fonts/tajawal-${s}-${w}.woff2) format("woff2");unicode-range:${ranges[s]}}`)).join('\n');
const json = v => JSON.stringify(v).replace(/</g, '\\u003c');
const put = { '<!--JSONLD-->': json(ld), '/*FONTS*/': fonts, '<!--MENU-->': core.menu(items), '<!--CATALOG-->': json({ items }),
  '<!--FAQ-->': faq.map(([q, a]) => `    <details><summary>${core.esc(q)}</summary><p>${core.esc(a)}</p></details>`).join('\n') };

let html = fs.readFileSync(at('page.html'), 'utf8');
for (const [mark, text] of Object.entries(put)) {
  if (html.split(mark).length !== 2) throw new Error('marker must appear once: ' + mark);
  html = html.replace(mark, () => text);
}
fs.writeFileSync(at('../index.html'), html);
console.log('index.html written with ' + items.length + ' services');
