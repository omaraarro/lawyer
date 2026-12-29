// Worker for elkhalifiabdelkrim.com
// - Serves the static site (assets) and injects the latest articles into the home pages.
// - Renders article pages from the D1 database: /articles, /articles/fr, /articles/:id
// - Admin API for the dashboard (/admin): password login, create/edit/publish articles.
// Admin login: username ADMIN_USER + PBKDF2 hash ADMIN_HASH (wrangler.jsonc vars); password changeable from the dashboard.

import { AREAS, MAROC, CITIES, CITIES_EN } from './content.js';

const SITE = 'https://elkhalifiabdelkrim.com';
const COOKIE = 'adm';
const SESSION_DAYS = 7;
const MONTHS = {
  ar: ['يناير','فبراير','مارس','أبريل','ماي','يونيو','يوليوز','غشت','شتنبر','أكتوبر','نونبر','دجنبر'],
  fr: ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'],
};
const T = {
  ar: { articles: 'مقالات', all: 'كل المقالات', lead: 'معلومات قانونية مبسطة حول القانون المغربي. لا تعوض دراسة ملفكم الخاص.',
        by: 'الأستاذ الخليفي عبد الكريم', read: 'قراءة في', min: 'دقائق', book: 'حجز موعد بالمكتب', home: '/',
        note: 'هذا المقال للتوعية العامة ولا يشكل استشارة قانونية. لكل ملف خصوصياته التي تتطلب دراسة الوثائق مع محامٍ.',
        empty: 'لا توجد مقالات منشورة بعد.', back: 'كل المقالات', list: '/articles', other: '/articles/fr', otherTxt: 'Articles en français' },
  fr: { articles: 'Articles', all: 'Tous les articles', lead: 'Le droit marocain expliqué simplement. Ces articles ne remplacent pas l\u2019étude de votre dossier.',
        by: 'Maître Elkhalifi Abdelkrim', read: 'Lecture :', min: 'min', book: 'Prendre rendez-vous', home: '/fr',
        note: 'Cet article est une information générale et ne constitue pas une consultation juridique. Chaque dossier a ses particularités.',
        empty: 'Aucun article publié pour le moment.', back: 'Tous les articles', list: '/articles/fr', other: '/articles', otherTxt: 'مقالات بالعربية' },
};

const SEED = {
  lang: 'ar', title: 'التطليق للشقاق: المراحل والآجال', category: 'الأسرة',
  excerpt: 'كيف تجري مسطرة الشقاق أمام قسم قضاء الأسرة، من محاولة الصلح إلى الحكم.',
  date: '2026-10-12',
  body: `<p>التطليق للشقاق مسطرة نظمتها مدونة الأسرة في المواد من 94 إلى 97، ويمكن لكل من الزوج أو الزوجة سلوكها عندما يستحكم الخلاف بينهما ويصعب استمرار الحياة الزوجية. نشرح هنا مراحلها الأساسية بشكل مبسط.</p><h2>1. تقديم الطلب</h2><p>يُقدَّم طلب التطليق للشقاق إلى قسم قضاء الأسرة بالمحكمة الابتدائية المختصة. يتضمن الطلب هوية الطرفين وعرضاً لأسباب الخلاف، وتُرفق به نسخة من عقد الزواج وما يثبت الوضعية العائلية.</p><h2>2. محاولة الصلح</h2><p>تقوم المحكمة بمحاولة إصلاح ذات البين بين الزوجين، ويمكنها أن تنتدب حكمين أو مجلس العائلة أو من تراه مؤهلاً لذلك. إذا وُجد أطفال، تُجرى محاولتان للصلح تفصل بينهما مدة لا تقل عن ثلاثين يوماً.</p><h2>3. الحكم ومستحقات الطرفين</h2><p>إذا تعذر الصلح واستمر الشقاق، تحكم المحكمة بالتطليق وتحدد المستحقات: مستحقات الزوجة، ونفقة الأطفال، والحضانة وحق الزيارة، مع مراعاة مسؤولية كل طرف في سبب الفراق عند تقدير التعويض.</p><h2>4. الأجل</h2><p>تنص المادة 97 من مدونة الأسرة على أن يُفصل في دعوى الشقاق داخل أجل لا يتجاوز ستة أشهر من تاريخ تقديم الطلب.</p><blockquote><strong>نصيحة عملية:</strong> احتفظوا بكل ما يثبت الدخل والمصاريف (كشوف الأجرة، الكراء، مصاريف التمدرس)، فهي أساس تقدير النفقة والمستحقات.</blockquote>`,
};

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const html = (body, status = 200, extra = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', ...extra } });
const fmtDate = (iso, lang) => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${+d} ${MONTHS[lang][+m - 1]} ${y}`; };
const textOf = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const readMinutes = (h) => Math.max(1, Math.round(textOf(h).split(' ').length / 200));
const today = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
const dayOffset = (n) => new Date(Date.now() + 3600e3 + n * 864e5).toISOString().slice(0, 10);
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS articles (id INTEGER PRIMARY KEY AUTOINCREMENT, lang TEXT NOT NULL, title TEXT NOT NULL, category TEXT DEFAULT '', excerpt TEXT DEFAULT '', body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', published_at TEXT, created_at TEXT, updated_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT, ts INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, name TEXT, phone TEXT, topic TEXT, pref_date TEXT, msg TEXT, lang TEXT, status TEXT DEFAULT 'new', note TEXT DEFAULT '')`),
    db.prepare(`CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, time TEXT DEFAULT '', kind TEXT DEFAULT 'rdv', title TEXT NOT NULL, phone TEXT DEFAULT '', place TEXT DEFAULT '', note TEXT DEFAULT '', done INTEGER DEFAULT 0, request_id INTEGER, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS visits (day TEXT, path TEXT, n INTEGER DEFAULT 0, PRIMARY KEY (day, path))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hits (day TEXT, path TEXT, views INTEGER DEFAULT 0, reloads INTEGER DEFAULT 0, PRIMARY KEY (day, path))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS visitors (day TEXT, vid TEXT, source TEXT, landing TEXT, PRIMARY KEY (day, vid))`),
  ]);
  const seeded = await db.prepare(`SELECT v FROM meta WHERE k='seeded'`).first();
  if (!seeded) {
    const now = new Date().toISOString();
    await db.batch([
      db.prepare(`INSERT INTO articles (lang,title,category,excerpt,body,status,published_at,created_at,updated_at) VALUES (?,?,?,?,?,'published',?,?,?)`)
        .bind(SEED.lang, SEED.title, SEED.category, SEED.excerpt, SEED.body, SEED.date, now, now),
      db.prepare(`INSERT INTO meta (k,v) VALUES ('seeded','1')`),
    ]);
  }
  ready = true;
}

/* ---------- HTML sanitizer (allow-list) ---------- */
const ALLOWED = new Set(['p', 'h2', 'h3', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'a', 'blockquote', 'br']);
const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'svg', 'math', 'noscript', 'template', 'link', 'meta', 'base', 'img', 'video', 'audio', 'canvas', 'head', 'title']);
async function sanitize(input) {
  const out = await new HTMLRewriter()
    .on('*', {
      element(el) {
        const tag = el.tagName.toLowerCase();
        if (DROP.has(tag)) return el.remove();
        if (!ALLOWED.has(tag)) {
          if (tag === 'div') { el.tagName = 'p'; } else { return el.removeAndKeepContent(); }
        }
        const attrs = [...el.attributes].map(([n]) => n);
        let href = el.getAttribute('href');
        attrs.forEach((n) => el.removeAttribute(n));
        if (tag === 'a') {
          href = (href || '').trim();
          if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(href)) {
            el.setAttribute('href', href);
            if (/^https?:\/\//i.test(href) && !href.startsWith(SITE)) { el.setAttribute('rel', 'noopener nofollow'); el.setAttribute('target', '_blank'); }
          } else el.removeAndKeepContent();
        }
      },
      comments(c) { c.remove(); },
    })
    .transform(new Response(`<body>${input}</body>`))
    .text();
  return out.replace(/^<body>|<\/body>$/g, '').replace(/<p>\s*(<br>)?\s*<\/p>/g, '').trim();
}

/* ---------- auth ----------
   Credentials: username env.ADMIN_USER, password stored only as a PBKDF2 hash
   (env.ADMIN_HASH, replaced by meta 'pw_hash' once changed from the dashboard).
   Sessions are signed with a random key kept in D1 (rotated on password change). */
const enc = new TextEncoder();
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pbkdf2(password, salt, iter) {
  const k = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$100000$${b64u(salt)}$${await pbkdf2(password, salt, 100000)}`;
}
async function storedHash(env) {
  return (await env.DB.prepare(`SELECT v FROM meta WHERE k='pw_hash'`).first('v')) || env.ADMIN_HASH || '';
}
async function checkPassword(given, stored) {
  const [alg, iter, salt, hash] = String(stored).split('$');
  if (alg !== 'pbkdf2' || !hash) return false;
  return safeEq(await pbkdf2(given, unb64u(salt), +iter), hash);
}
async function sessionKey(env) {
  let k = await env.DB.prepare(`SELECT v FROM meta WHERE k='session_key'`).first('v');
  if (!k) {
    k = b64u(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.prepare(`INSERT OR IGNORE INTO meta (k,v) VALUES ('session_key',?)`).bind(k).run();
    k = await env.DB.prepare(`SELECT v FROM meta WHERE k='session_key'`).first('v');
  }
  return k;
}
async function sign(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function makeSession(env) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  return `${exp}.${await sign(await sessionKey(env), String(exp))}`;
}
async function isAuthed(req, env) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  return safeEq(sig, await sign(await sessionKey(env), exp));
}
function safeEq(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const cookie = (v, maxAge) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

/* ---------- public rendering ---------- */
/* ---------- cabinet settings (editable in the dashboard) ---------- */
const DEFAULTS = {
  phone: '06 63 41 74 73', whatsapp: '06 63 41 74 73', email: 'abdelkrim.elkhalifi@gmail.com',
  address_ar: '', address_fr: '',
  hours_week: '08:00 – 19:30', hours_sat: '09:00 – 18:00', hours_sun: '',
  notice_on: false, notice_ar: '', notice_fr: '',
};
let settingsCache = null, settingsAt = 0;
async function getSettings(env) {
  if (settingsCache && Date.now() - settingsAt < 60e3) return settingsCache;
  const v = await env.DB.prepare(`SELECT v FROM meta WHERE k='settings'`).first('v');
  let saved = {}; try { saved = v ? JSON.parse(v) : {}; } catch {}
  settingsCache = { ...DEFAULTS, ...saved }; settingsAt = Date.now();
  return settingsCache;
}
const digits = (s) => String(s || '').replace(/\D/g, '');
const intl = (s) => { let d = digits(s); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '212' + d.slice(1); return d; };
function applySettings(t, lang, st) {
  const tel = intl(st.phone) || '212663417473', wa = intl(st.whatsapp) || tel;
  t = t.replace(/\+212663417473|212663417473|06 63 41 74 73|abdelkrim\.elkhalifi@gmail\.com/g, (m) =>
    m === '+212663417473' ? '+' + tel : m === '212663417473' ? wa : m === '06 63 41 74 73' ? esc(st.phone) : esc(st.email));
  const addr = lang === 'fr' ? st.address_fr : st.address_ar;
  if (addr) t = t.replace(/<span class="ph">(الشارع والرقم|N° et rue)<\/span>/g, esc(addr));
  const L = lang === 'fr' ? ['Lundi au vendredi', 'Samedi', 'Dimanche', 'Fermé'] : ['الاثنين إلى الجمعة', 'السبت', 'الأحد', 'مغلق'];
  const h = (v) => (v ? `<span dir="ltr">${esc(v)}</span>` : `<span>${L[3]}</span>`);
  t = t.replace(/<div class="hours">[\s\S]*?<\/div>/, `<div class="hours"><span>${L[0]}</span>${h(st.hours_week)}<span>${L[1]}</span>${h(st.hours_sat)}<span>${L[2]}</span>${h(st.hours_sun)}</div>`);
  if (st.hours_week !== DEFAULTS.hours_week) {
    const wk = st.hours_week ? `<bdi dir="ltr">${esc(st.hours_week)}</bdi>` : L[3];
    t = t.replace('الاثنين إلى الجمعة، 8:00 إلى 19:30', `الاثنين إلى الجمعة، ${wk}`).replace('Du lundi au vendredi, 8h à 19h30', `Du lundi au vendredi, ${wk}`);
  }
  const note = lang === 'fr' ? st.notice_fr : st.notice_ar;
  if (st.notice_on && note) t = t.replace('<header class="top">', `<div class="notice" role="note">${esc(note)}</div>\n<header class="top">`);
  return t;
}
/* ---------- visitor stats ----------
   Counted from a small beacon sent by the page's own script (/api/hit), so robots that
   don't run JavaScript are not counted. A visitor = anonymous daily hash of IP + browser
   (salted, never stored in clear, no cookie). Reloads are counted apart from real views. */
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|monitor|curl|wget|python|headless|lighthouse|httpclient|java\/|phantom|selenium|puppeteer|playwright/i;
const SOURCES = [
  ['google', /(^|\.)google\.[a-z.]+$|^com\.google\./], ['facebook', /(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/],
  ['instagram', /(^|\.)instagram\.com$/], ['whatsapp', /(^|\.)(whatsapp\.com|wa\.me)$/], ['linkedin', /(^|\.)(linkedin\.com|lnkd\.in)$/],
  ['tiktok', /(^|\.)tiktok\.com$/], ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/], ['twitter', /(^|\.)(twitter\.com|x\.com|t\.co)$/],
  ['search', /(^|\.)(bing\.com|yahoo\.com|duckduckgo\.com|yandex\.[a-z]+|ecosia\.org|qwant\.com|baidu\.com)$/],
];
function classify(ref, qs) {
  const q = new URLSearchParams(qs || '');
  const utm = (q.get('utm_source') || q.get('src') || '').toLowerCase().trim();
  if (utm) {
    for (const [k] of SOURCES) if (utm.includes(k === 'twitter' ? 'twitter' : k)) return k;
    if (/^(wa|whats)/.test(utm)) return 'whatsapp';
    if (/^(fb|meta)/.test(utm)) return 'facebook';
    if (/^(ig|insta)/.test(utm)) return 'instagram';
    return 'utm:' + utm.slice(0, 40);
  }
  if (q.get('fbclid')) return 'facebook';
  if (q.get('gclid') || q.get('gbraid') || q.get('wbraid')) return 'google';
  let host = '';
  try { const u = new URL(ref); host = u.protocol === 'android-app:' ? u.hostname : u.hostname.replace(/^www\./, ''); } catch { return 'direct'; }
  if (!host || host.endsWith('elkhalifiabdelkrim.com') || host.endsWith('workers.dev')) return 'direct';
  for (const [k, re] of SOURCES) if (re.test(host)) return k;
  return 'site:' + host.slice(0, 60);
}
async function visitorId(env, req) {
  let salt = await env.DB.prepare(`SELECT v FROM meta WHERE k='visit_salt'`).first('v');
  if (!salt) {
    await env.DB.prepare(`INSERT OR IGNORE INTO meta (k,v) VALUES ('visit_salt',?)`).bind(b64u(crypto.getRandomValues(new Uint8Array(24)))).run();
    salt = await env.DB.prepare(`SELECT v FROM meta WHERE k='visit_salt'`).first('v');
  }
  const raw = `${salt}|${today()}|${req.headers.get('cf-connecting-ip') || ''}|${req.headers.get('user-agent') || ''}`;
  return b64u(await crypto.subtle.digest('SHA-256', enc.encode(raw))).slice(0, 22);
}
async function recordHit(req, env, bodyText) {
  const ua = req.headers.get('user-agent') || '';
  if (!ua || BOT.test(ua)) return;
  if ((req.headers.get('cookie') || '').includes(`${COOKIE}=`)) return; // don't count the lawyer's own visits
  let b = {}; try { b = JSON.parse(bodyText); } catch { return; }
  let path = String(b.p || '').slice(0, 60);
  if (path === '/index.html') path = '/'; if (path === '/fr.html') path = '/fr';
  path = path.replace(/\/$/, '') || '/';
  if (!/^\/(fr|articles(\/fr|\/\d+)?|(fr\/)?avocat-maroc|(fr\/)?avocat-casablanca\/[a-z-]+)?$/.test(path)) return;
  const day = today(), reload = b.t === 'reload';
  const vid = await visitorId(env, req);
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO visitors (day,vid,source,landing) VALUES (?,?,?,?)`).bind(day, vid, classify(String(b.r || '').slice(0, 300), String(b.q || '').slice(0, 300)), path),
    env.DB.prepare(`INSERT INTO hits (day,path,views,reloads) VALUES (?,?,?,?) ON CONFLICT(day,path) DO UPDATE SET views=views+excluded.views, reloads=reloads+excluded.reloads`).bind(day, path, reload ? 0 : 1, reload ? 1 : 0),
  ]);
}

async function shell(env, req, lang) {
  const res = await env.ASSETS.fetch(new Request(new URL(lang === 'fr' ? '/fr' : '/', req.url)));
  let t = await res.text();
  t = t.replace(/<script>\n\/\* Language:[\s\S]*?<\/script>\n/, '')               // no auto language redirect on article pages
       .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
       .replace(/<link rel="alternate" hreflang[^>]*>\n/g, '')
       .replace(/(<a [^>]*?)href="#(?!main")/g, `$1href="${T[lang].home}#`)
       .replace(/href="\.\/"/g, 'href="/"').replace(/href="(\/)?fr(\.html)?"/g, 'href="/fr"')
       .replace(/(src|srcset|href)="(img|styles)/g, '$1="/$2').replace(/, img\//g, ', /img/');
  return applySettings(t, lang, await getSettings(env));
}
function fill(t, { title, desc, canonical, main, extraHead = '', alt }) {
  if (alt) {
    // header/footer language links point to the same page in the other language
    t = t.replace(/(<a [^>]*?)href="[^"]*"([^>]*hreflang="(ar|fr)")/g, (m, a, b) => `${a}href="${alt.other}"${b}`);
    extraHead += `<link rel="alternate" hreflang="${alt.lang}" href="${canonical}"><link rel="alternate" hreflang="${alt.lang === 'ar' ? 'fr' : 'ar'}" href="${SITE}${alt.other}"><link rel="alternate" hreflang="x-default" href="${alt.lang === 'ar' ? canonical : SITE + alt.other}">`;
  }
  t = t.replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${canonical}">`);
  return t.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`)
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${canonical}">${extraHead}`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`)
    .replace(/<main id="main">[\s\S]*?<\/main>/, `<main id="main">${main}</main>`);
}
const zel = '<svg class="zel" aria-hidden="true"><rect width="100%" height="100%" fill="url(#z)"/></svg>';
function card(a, lang) {
  return `<a class="post" href="/articles/${a.id}"><div class="cov">${zel.replace('class="zel"', '')}${a.category ? `<b>${esc(a.category)}</b>` : ''}</div><div class="t"><h3>${esc(a.title)}</h3><p>${esc(a.excerpt || textOf(a.body).slice(0, 150))}</p><time datetime="${esc((a.published_at || '').slice(0, 10))}">${fmtDate(a.published_at, lang)}</time></div></a>`;
}
async function latest(env, lang, n) {
  const r = await env.DB.prepare(`SELECT id,lang,title,category,excerpt,body,published_at FROM articles WHERE status='published' AND lang=? AND published_at<=? ORDER BY published_at DESC, id DESC LIMIT ?`).bind(lang, today(), n).all();
  return r.results || [];
}
function officeLd(lang, st) {
  const fr = lang === 'fr';
  const hours = [];
  const parse = (v, days) => { const m = String(v || '').match(/(\d{1,2})[:h.]?(\d{2})?\s*[–-]\s*(\d{1,2})[:h.]?(\d{2})?/); if (m) hours.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: days, opens: `${m[1].padStart(2, '0')}:${m[2] || '00'}`, closes: `${m[3].padStart(2, '0')}:${m[4] || '00'}` }); };
  parse(st.hours_week, ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']); parse(st.hours_sat, 'Saturday'); parse(st.hours_sun, 'Sunday');
  const addr = { '@type': 'PostalAddress', addressLocality: 'Casablanca', addressRegion: 'Casablanca-Settat', postalCode: '20600', addressCountry: 'MA' };
  const street = fr ? st.address_fr : st.address_ar; if (street) addr.streetAddress = street;
  return {
    '@context': 'https://schema.org', '@type': ['Attorney', 'LegalService'], '@id': SITE + '/#office',
    name: fr ? 'Maître Elkhalifi Abdelkrim, avocat à Casablanca' : 'الأستاذ الخليفي عبد الكريم، محامٍ بالدار البيضاء',
    alternateName: [fr ? 'الأستاذ الخليفي عبد الكريم' : 'Maître Elkhalifi Abdelkrim', 'Cabinet Elkhalifi', 'Avocat Elkhalifi Casablanca'],
    url: SITE + (fr ? '/fr' : '/'), image: [SITE + '/img/og.jpg', SITE + '/img/avatar-192.jpg'], logo: { '@type': 'ImageObject', url: SITE + '/img/logo-512.png', width: 512, height: 512 },
    telephone: '+' + (intl(st.phone) || '212663417473'), email: st.email, priceRange: '$$',
    address: addr, geo: { '@type': 'GeoCoordinates', latitude: 33.6033131, longitude: -7.5163551 },
    hasMap: 'https://maps.app.goo.gl/TBDZTzGZH8xp4rPT7', openingHoursSpecification: hours,
    availableLanguage: ['ar', 'fr'], knowsLanguage: ['ar', 'fr'],
    areaServed: [...CITIES_EN.map((n) => ({ '@type': 'City', name: n })), { '@type': 'Country', name: 'Morocco' }],
    knowsAbout: AREAS.map((a) => a.service),
    hasOfferCatalog: { '@type': 'OfferCatalog', name: fr ? 'Domaines d\u2019intervention' : 'مجالات الممارسة',
      itemListElement: AREAS.map((a) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: a[lang].name, url: SITE + areaUrl(a.slug, lang) } })) },
    founder: { '@type': 'Person', name: fr ? 'Abdelkrim Elkhalifi' : 'عبد الكريم الخليفي', jobTitle: fr ? 'Avocat au Barreau de Casablanca' : 'محامٍ بهيئة الدار البيضاء' },
    memberOf: { '@type': 'Organization', name: fr ? 'Barreau de Casablanca' : 'هيئة المحامين بالدار البيضاء' },
  };
}
async function homePage(env, req, lang) {
  const res = await env.ASSETS.fetch(req);
  if (!res.ok || !(res.headers.get('content-type') || '').includes('text/html')) return res;
  let t = await res.text();
  const [items, st] = await Promise.all([latest(env, lang, 3), getSettings(env)]);
  t = applySettings(t, lang, st);
  const site = { '@context': 'https://schema.org', '@type': 'WebSite', '@id': SITE + '/#website', url: SITE + '/', name: 'الأستاذ الخليفي عبد الكريم',
    alternateName: ['Maître Elkhalifi Abdelkrim', 'Avocat Elkhalifi Casablanca', 'elkhalifiabdelkrim.com'], inLanguage: ['ar', 'fr'], publisher: { '@id': SITE + '/#office' } };
  const qa = [...t.matchAll(/<details><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map((m) => [textOf(m[1]), textOf(m[2])]);
  t = t.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, ldTag(officeLd(lang, st)) + ldTag(site) + (qa.length ? ldTag(faqLd(qa)) : ''));
  t = items.length ? t.replace('<!--POSTS-->', items.map((a) => card(a, lang)).join('')) : t.replace(/<!--ARTICLES-->[\s\S]*?<!--\/ARTICLES-->/, '');
  return html(t, 200);
}
async function listPage(env, req, lang) {
  const items = await latest(env, lang, 100);
  const L = T[lang];
  const main = `<section class="hero">${zel}<div class="wrap" style="grid-template-columns:1fr;padding-block:clamp(40px,6vw,72px)"><div style="max-width:780px"><span class="kicker">${esc(L.by)}</span><h1>${L.articles}</h1><p class="lead">${L.lead}</p><p><a class="lang" style="color:#fff;border-color:rgba(255,255,255,.3)" href="${L.other}">${L.otherTxt}</a></p></div></div></section>
<section class="band paper"><div class="wrap">${items.length ? `<div class="posts">${items.map((a) => card(a, lang)).join('')}</div>` : `<p class="lead">${L.empty}</p>`}</div></section>`;
  const t = fill(await shell(env, req, lang), { title: `${L.articles} | ${L.by}`, desc: L.lead, canonical: `${SITE}${L.list}`, main });
  return html(t);
}
async function articlePage(env, req, id) {
  const a = await env.DB.prepare(`SELECT * FROM articles WHERE id=?`).bind(id).first();
  const preview = a && a.status !== 'published' || (a && a.published_at > today());
  if (!a || (preview && !(await isAuthed(req, env)))) return notFound(env, req);
  const lang = a.lang === 'fr' ? 'fr' : 'ar', L = T[lang];
  const desc = a.excerpt || textOf(a.body).slice(0, 160);
  const ld = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline: a.title.slice(0, 110), description: desc, image: SITE + '/img/og.jpg', mainEntityOfPage: `${SITE}/articles/${a.id}`, datePublished: (a.published_at || '').slice(0, 10), dateModified: (a.updated_at || a.published_at || '').slice(0, 10), inLanguage: lang, author: { '@type': 'Person', name: L.by, url: SITE + (lang === 'fr' ? '/fr' : '/') }, publisher: { '@type': 'Organization', '@id': SITE + '/#office', name: L.by, logo: { '@type': 'ImageObject', url: SITE + '/img/logo-512.png' } } }).replace(/</g, '\\u003c')}</script>`;
  const main = `<article>${preview ? '<p style="background:#fff3c4;color:#5a4500;text-align:center;margin:0;padding:10px;font-weight:600">Aperçu : cet article n\u2019est pas encore publié</p>' : ''}
 <header class="hero">${zel}<div class="wrap" style="grid-template-columns:1fr;padding-block:clamp(40px,6vw,72px)"><div style="max-width:780px">
  <a class="kicker" href="${L.list}" style="text-decoration:none">${L.articles}${a.category ? ' · ' + esc(a.category) : ''}</a>
  <h1>${esc(a.title)}</h1>
  <p class="lead">${esc(L.by)} · <time datetime="${esc((a.published_at || '').slice(0, 10))}">${fmtDate(a.published_at, lang)}</time> · ${L.read} ${readMinutes(a.body)} ${L.min}</p>
 </div></div></header>
 <div class="band"><div class="wrap prose">${a.body}
  <p class="note">${L.note}</p>
  <p class="cta"><a class="btn btn-main" href="${L.home}#contact">${L.book}</a> <a class="btn btn-ghost" href="${L.list}">${L.back}</a></p>
 </div></div>
</article>`;
  const t = fill(await shell(env, req, lang), { title: a.title.length > 55 ? a.title : `${a.title} | ${L.by}`, desc, canonical: `${SITE}/articles/${a.id}`, main, extraHead: ld + (preview ? '<meta name="robots" content="noindex">' : '') });
  return html(t, 200, preview ? { 'x-robots-tag': 'noindex' } : {});
}
/* ---------- SEO landing pages ---------- */
const SEO_T = {
  ar: { home: 'الرئيسية', areas: 'مجالات الممارسة', what: 'ما نقوم به', how: 'كيف نشتغل', docs: 'الوثائق المفيدة للموعد الأول', faq: 'أسئلة شائعة', other: 'مجالات أخرى',
        cta: 'حجز موعد بالمكتب', call: 'اتصال', maroc: 'ملفاتكم في جميع مدن المغرب', marocLead: 'المكتب بالدار البيضاء، ونتابع ملفاتكم أمام محاكم الرباط ومراكش وطنجة وفاس وأكادير وغيرها.',
        kicker: 'مكتب محاماة · الدار البيضاء', regions: 'المدن والجهات', cities: 'نستقبل موكلين من', allAreas: 'كل مجالات الممارسة', base: '/avocat-casablanca/', marocUrl: '/avocat-maroc' },
  fr: { home: 'Accueil', areas: 'Domaines d\u2019intervention', what: 'Ce que nous faisons', how: 'Notre méthode', docs: 'Documents utiles pour le premier rendez-vous', faq: 'Questions fréquentes', other: 'Autres domaines',
        cta: 'Prendre rendez-vous', call: 'Appeler', maroc: 'Vos dossiers dans tout le Maroc', marocLead: 'Cabinet à Casablanca, dossiers suivis devant les tribunaux de Rabat, Marrakech, Tanger, Fès, Agadir et ailleurs.',
        kicker: 'Cabinet d\u2019avocat · Casablanca', regions: 'Villes et régions', cities: 'Nous recevons des clients de', allAreas: 'Tous les domaines', base: '/fr/avocat-casablanca/', marocUrl: '/fr/avocat-maroc' },
};
const areaUrl = (slug, lang) => SEO_T[lang].base + slug;
function crumbs(lang, items) {
  const all = [[SEO_T[lang].home, lang === 'fr' ? '/fr' : '/'], ...items];
  const ld = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: all.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + u })) };
  return { html: `<nav class="crumbs" aria-label="breadcrumb">${all.map(([n, u], i) => i < all.length - 1 ? `<a href="${u}">${esc(n)}</a>` : `<span aria-current="page">${esc(n)}</span>`).join(' <span aria-hidden="true">/</span> ')}</nav>`, ld };
}
const ldTag = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
function faqLd(faq) { return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }; }
function heroBlock(kicker, h1, lead, crumbHtml) {
  return `<section class="hero">${zel}<div class="wrap" style="grid-template-columns:1fr;padding-block:clamp(36px,5.5vw,68px)"><div style="max-width:820px">${crumbHtml}<span class="kicker">${kicker}</span><h1>${esc(h1)}</h1><p class="lead">${esc(lead)}</p></div></div></section>`;
}
function ctaBlock(lang, st) {
  const L = SEO_T[lang], tel = '+' + (intl(st.phone) || '212663417473');
  return `<p class="cta"><a class="btn btn-main" href="${T[lang].home}#contact">${L.cta}</a> <a class="btn btn-ghost" href="tel:${tel}">${L.call} <bdi dir="ltr">${esc(st.phone)}</bdi></a></p>`;
}
async function areaPage(env, req, lang, slug) {
  const A = AREAS.find((a) => a.slug === slug);
  if (!A) return notFound(env, req);
  const c = A[lang], L = SEO_T[lang], other = lang === 'ar' ? 'fr' : 'ar', st = await getSettings(env);
  const canonical = SITE + areaUrl(slug, lang);
  const cr = crumbs(lang, [[L.areas, (lang === 'fr' ? '/fr' : '/') + '#areas'], [c.name, areaUrl(slug, lang)]]);
  const list = (arr, tag = 'ul') => `<${tag}>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</${tag}>`;
  const main = `${heroBlock(L.kicker, c.h1, c.desc, cr.html)}
<section class="band"><div class="wrap prose">
 <p class="lead-p">${esc(c.intro)}</p>
 <h2>${L.what}</h2>${list(c.items)}
 <h2>${L.how}</h2>${list(c.steps, 'ol')}
 <h2>${L.docs}</h2>${list(c.docs)}
 ${ctaBlock(lang, st)}
</div></section>
<section class="band paper"><div class="wrap"><div class="head"><h2>${L.faq}</h2></div><div class="faq">${c.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></div></section>
<section class="band"><div class="wrap">
 <div class="head"><h2>${L.other}</h2></div>
 <div class="chips">${AREAS.filter((x) => x.slug !== slug).map((x) => `<a class="chip" href="${areaUrl(x.slug, lang)}">${esc(x[lang].name)}</a>`).join('')}</div>
 <p style="margin-top:22px"><a href="${L.marocUrl}"><b>${L.maroc}</b></a> · ${esc(L.marocLead)}</p>
</div></section>`;
  const service = { '@context': 'https://schema.org', '@type': 'Service', name: c.h1, serviceType: A.service, description: c.desc, inLanguage: lang, url: canonical,
    provider: { '@type': 'Attorney', '@id': SITE + '/#office', name: lang === 'fr' ? 'Maître Elkhalifi Abdelkrim' : 'الأستاذ الخليفي عبد الكريم' },
    areaServed: [{ '@type': 'City', name: 'Casablanca' }, { '@type': 'Country', name: 'Morocco' }] };
  const t = fill(await shell(env, req, lang), { title: c.title, desc: c.desc, canonical, main, alt: { lang, other: areaUrl(slug, other) },
    extraHead: ldTag(service) + ldTag(cr.ld) + ldTag(faqLd(c.faq)) });
  return html(t);
}
async function marocPage(env, req, lang) {
  const c = MAROC[lang], L = SEO_T[lang], other = lang === 'ar' ? 'fr' : 'ar', st = await getSettings(env);
  const canonical = SITE + L.marocUrl;
  const cr = crumbs(lang, [[L.maroc, L.marocUrl]]);
  const main = `${heroBlock(L.kicker, c.h1, c.desc, cr.html)}
<section class="band"><div class="wrap prose">
 <p class="lead-p">${esc(c.intro)}</p>
 <h2>${L.how}</h2><ol>${c.how.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
 <h2>${L.regions}</h2>
 ${c.regions.map(([h, p]) => `<h3>${esc(h)}</h3><p>${esc(p)}</p>`).join('')}
 ${ctaBlock(lang, st)}
</div></section>
<section class="band paper"><div class="wrap">
 <div class="head"><h2>${L.areas}</h2></div>
 <div class="chips">${AREAS.map((x) => `<a class="chip" href="${areaUrl(x.slug, lang)}">${esc(x[lang].name)}</a>`).join('')}</div>
 <p class="muted-p" style="margin-top:22px">${L.cities} : ${CITIES[lang].map(esc).join(lang === 'ar' ? '، ' : ', ')}.</p>
</div></section>`;
  const t = fill(await shell(env, req, lang), { title: c.title, desc: c.desc, canonical, main, alt: { lang, other: SEO_T[other].marocUrl }, extraHead: ldTag(cr.ld) });
  return html(t);
}

async function notFound(env, req) {
  const r = await env.ASSETS.fetch(new Request(new URL('/404.html', req.url)));
  return r.ok ? new Response(r.body, { status: 404, headers: r.headers }) : new Response('Not found', { status: 404 });
}
async function sitemap(env) {
  const r = await env.DB.prepare(`SELECT id,lang,updated_at FROM articles WHERE status='published' AND published_at<=?`).bind(today()).all();
  const alt = (ar, fr) => `<xhtml:link rel="alternate" hreflang="ar" href="${SITE}${ar}"/><xhtml:link rel="alternate" hreflang="fr" href="${SITE}${fr}"/><xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${ar}"/>`;
  const pair = (ar, fr, pr) => [ar, fr].map((u) => `<url><loc>${SITE}${u}</loc>${alt(ar, fr)}<priority>${pr}</priority></url>`).join('');
  const urls = [pair('/', '/fr', '1.0'), pair('/avocat-maroc', '/fr/avocat-maroc', '0.8'),
    ...AREAS.map((x) => pair(areaUrl(x.slug, 'ar'), areaUrl(x.slug, 'fr'), '0.9')),
    `<url><loc>${SITE}/articles</loc><priority>0.6</priority></url><url><loc>${SITE}/articles/fr</loc><priority>0.6</priority></url>`,
    ...(r.results || []).map((x) => `<url><loc>${SITE}/articles/${x.id}</loc><lastmod>${(x.updated_at || '').slice(0, 10)}</lastmod><priority>0.7</priority></url>`)];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

/* ---------- admin API ---------- */
async function readBody(req) { try { return await req.json(); } catch { return null; } }
async function cleanArticle(b) {
  const lang = b.lang === 'fr' ? 'fr' : 'ar';
  const title = String(b.title || '').trim().slice(0, 200);
  const body = await sanitize(String(b.body || '').slice(0, 200000));
  const status = b.status === 'published' ? 'published' : 'draft';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(b.published_at || '') ? b.published_at : today();
  return { lang, title, body, status, published_at: date, category: String(b.category || '').trim().slice(0, 60), excerpt: String(b.excerpt || '').trim().slice(0, 300) };
}
async function api(req, env, path) {
  const method = req.method;
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  if (path === '/api/login' && method === 'POST') {
    const stored = await storedHash(env);
    if (!stored || !env.ADMIN_USER) return json({ error: 'not_configured' }, 503);
    const since = Date.now() - 15 * 60e3;
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM login_attempts WHERE ip=? AND ts>?`).bind(ip, since).first('n');
    if (n >= 5) return json({ error: 'too_many' }, 429);
    const b = await readBody(req);
    const okUser = !!b && typeof b.username === 'string' && safeEq(b.username.trim().toLowerCase(), String(env.ADMIN_USER).toLowerCase());
    const okPw = !!b && typeof b.password === 'string' && b.password.length <= 200 && (await checkPassword(b.password, stored));
    if (!okUser || !okPw) {
      await env.DB.prepare(`INSERT INTO login_attempts (ip,ts) VALUES (?,?)`).bind(ip, Date.now()).run();
      return json({ error: 'bad_credentials' }, 401);
    }
    await env.DB.prepare(`DELETE FROM login_attempts WHERE ip=? OR ts<?`).bind(ip, since).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie(await makeSession(env), SESSION_DAYS * 86400) });
  }
  if (path === '/api/contact' && method === 'POST') {
    const b = (await readBody(req)) || {};
    if (b.website) return json({ ok: true }); // honeypot: silently ignore bots
    const str = (v, n) => String(v ?? '').trim().slice(0, n);
    const name = str(b.name, 100), phone = str(b.phone, 30);
    if (!name || digits(phone).length < 9) return json({ error: 'invalid' }, 400);
    const key = 'c:' + ip, since = Date.now() - 3600e3;
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM login_attempts WHERE ip=? AND ts>?`).bind(key, since).first('n');
    if (n >= 5) return json({ error: 'too_many' }, 429);
    const pref = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '';
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO requests (created_at,name,phone,topic,pref_date,msg,lang) VALUES (?,?,?,?,?,?,?)`)
        .bind(new Date().toISOString(), name, phone, str(b.topic, 80), pref, str(b.msg, 1000), b.lang === 'fr' ? 'fr' : 'ar'),
      env.DB.prepare(`INSERT INTO login_attempts (ip,ts) VALUES (?,?)`).bind(key, Date.now()),
    ]);
    return json({ ok: true });
  }
  if (path === '/api/logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
  if (path === '/api/me') return json({ authed: await isAuthed(req, env), configured: !!(env.ADMIN_USER && (await storedHash(env))) });

  if (!(await isAuthed(req, env))) return json({ error: 'unauthorized' }, 401);
  if (method !== 'GET' && req.headers.get('x-admin') !== '1') return json({ error: 'bad_request' }, 400);

  /* overview */
  if (path === '/api/overview' && method === 'GET') {
    const t = today(), from30 = dayOffset(-29);
    const [nr, reqs, agenda, visits, pages, arts, sources] = await env.DB.batch([
      env.DB.prepare(`SELECT COUNT(*) AS n FROM requests WHERE status='new'`),
      env.DB.prepare(`SELECT id,created_at,name,phone,topic,pref_date,status FROM requests WHERE status IN ('new','callback') ORDER BY created_at DESC LIMIT 5`),
      env.DB.prepare(`SELECT * FROM appointments WHERE date>=? AND date<=? AND done=0 ORDER BY date, time LIMIT 20`).bind(t, dayOffset(7)),
      env.DB.prepare(`SELECT v.day, v.n AS visitors, COALESCE(h.views,0) AS views, COALESCE(h.reloads,0) AS reloads FROM (SELECT day, COUNT(*) AS n FROM visitors WHERE day>=? GROUP BY day) v LEFT JOIN (SELECT day, SUM(views) AS views, SUM(reloads) AS reloads FROM hits WHERE day>=? GROUP BY day) h ON h.day=v.day ORDER BY v.day`).bind(from30, from30),
      env.DB.prepare(`SELECT path, SUM(views) AS n FROM hits WHERE day>=? GROUP BY path ORDER BY n DESC LIMIT 6`).bind(from30),
      env.DB.prepare(`SELECT status, COUNT(*) AS n FROM articles GROUP BY status`),
      env.DB.prepare(`SELECT source, COUNT(*) AS n FROM visitors WHERE day>=? GROUP BY source ORDER BY n DESC`).bind(from30),
    ]);
    const titles = {};
    const ids = (pages.results || []).map((r) => (r.path.match(/^\/articles\/(\d+)$/) || [])[1]).filter(Boolean);
    if (ids.length) (await env.DB.prepare(`SELECT id,title FROM articles WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results.forEach((a) => { titles['/articles/' + a.id] = a.title; });
    return json({
      today: t, from: from30, new_requests: nr.results[0].n, requests: reqs.results, agenda: agenda.results,
      visits: visits.results, sources: sources.results || [], pages: (pages.results || []).map((r) => ({ ...r, title: titles[r.path] || '' })),
      articles: Object.fromEntries((arts.results || []).map((r) => [r.status, r.n])),
    });
  }

  /* appointment requests from the site form */
  if (path === '/api/requests' && method === 'GET') {
    await env.DB.prepare(`DELETE FROM requests WHERE created_at < ?`).bind(new Date(Date.now() - 365 * 864e5).toISOString()).run(); // keep 12 months max (loi 09-08)
    const r = await env.DB.prepare(`SELECT * FROM requests ORDER BY created_at DESC LIMIT 500`).all();
    return json({ items: r.results || [] });
  }
  const rq = path.match(/^\/api\/requests\/(\d+)$/);
  if (rq) {
    const id = +rq[1];
    if (method === 'PUT') {
      const b = (await readBody(req)) || {};
      const status = ['new', 'callback', 'booked', 'done'].includes(b.status) ? b.status : 'new';
      await env.DB.prepare(`UPDATE requests SET status=?, note=? WHERE id=?`).bind(status, String(b.note || '').slice(0, 1000), id).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') { await env.DB.prepare(`DELETE FROM requests WHERE id=?`).bind(id).run(); return json({ ok: true }); }
  }

  /* agenda */
  if (path === '/api/appointments' && method === 'GET') {
    const r = await env.DB.prepare(`SELECT * FROM appointments WHERE date>=? ORDER BY date, time LIMIT 1000`).bind(dayOffset(-90)).all();
    return json({ items: r.results || [], today: today() });
  }
  const cleanAppt = (b) => ({
    date: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '',
    time: /^\d{2}:\d{2}$/.test(b.time || '') ? b.time : '',
    kind: ['rdv', 'audience', 'expertise', 'autre'].includes(b.kind) ? b.kind : 'rdv',
    title: String(b.title || '').trim().slice(0, 150), phone: String(b.phone || '').trim().slice(0, 30),
    place: String(b.place || '').trim().slice(0, 150), note: String(b.note || '').trim().slice(0, 1000),
    done: b.done ? 1 : 0, request_id: Number.isInteger(b.request_id) ? b.request_id : null,
  });
  if (path === '/api/appointments' && method === 'POST') {
    const a = cleanAppt((await readBody(req)) || {});
    if (!a.date || !a.title) return json({ error: 'invalid' }, 400);
    const r = await env.DB.prepare(`INSERT INTO appointments (date,time,kind,title,phone,place,note,done,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`)
      .bind(a.date, a.time, a.kind, a.title, a.phone, a.place, a.note, a.done, a.request_id, new Date().toISOString()).first();
    if (a.request_id) await env.DB.prepare(`UPDATE requests SET status='booked' WHERE id=?`).bind(a.request_id).run();
    return json({ id: r.id });
  }
  const ap = path.match(/^\/api\/appointments\/(\d+)$/);
  if (ap) {
    const id = +ap[1];
    if (method === 'PUT') {
      const a = cleanAppt((await readBody(req)) || {});
      if (!a.date || !a.title) return json({ error: 'invalid' }, 400);
      await env.DB.prepare(`UPDATE appointments SET date=?,time=?,kind=?,title=?,phone=?,place=?,note=?,done=? WHERE id=?`)
        .bind(a.date, a.time, a.kind, a.title, a.phone, a.place, a.note, a.done, id).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') { await env.DB.prepare(`DELETE FROM appointments WHERE id=?`).bind(id).run(); return json({ ok: true }); }
  }

  /* cabinet settings */
  if (path === '/api/settings' && method === 'GET') return json(await getSettings(env));
  if (path === '/api/settings' && method === 'PUT') {
    const b = (await readBody(req)) || {};
    const out = {};
    for (const k of Object.keys(DEFAULTS)) {
      if (k === 'notice_on') out[k] = !!b[k];
      else out[k] = String(b[k] ?? DEFAULTS[k]).trim().slice(0, k.startsWith('notice') ? 300 : 120);
    }
    if (digits(out.phone).length < 9) return json({ error: 'bad_phone' }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) return json({ error: 'bad_email' }, 400);
    await env.DB.prepare(`INSERT INTO meta (k,v) VALUES ('settings',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(out)).run();
    settingsCache = { ...DEFAULTS, ...out }; settingsAt = Date.now();
    return json(settingsCache);
  }

  if (path === '/api/password' && method === 'POST') {
    const b = (await readBody(req)) || {};
    if (typeof b.current !== 'string' || !(await checkPassword(b.current, await storedHash(env)))) return json({ error: 'bad_password' }, 403);
    if (typeof b.next !== 'string' || b.next.length < 10 || b.next.length > 200) return json({ error: 'weak_password' }, 400);
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO meta (k,v) VALUES ('pw_hash',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(await hashPassword(b.next)),
      env.DB.prepare(`DELETE FROM meta WHERE k='session_key'`),
    ]);
    return json({ ok: true }, 200, { 'set-cookie': cookie(await makeSession(env), SESSION_DAYS * 86400) });
  }
  if (path === '/api/articles' && method === 'GET') {
    const r = await env.DB.prepare(`SELECT id,lang,title,category,status,published_at,updated_at,length(body) AS size FROM articles ORDER BY COALESCE(updated_at,created_at) DESC`).all();
    return json({ items: r.results || [], today: today() });
  }
  if (path === '/api/articles' && method === 'POST') {
    const a = await cleanArticle((await readBody(req)) || {});
    if (!a.title) return json({ error: 'title_required' }, 400);
    const now = new Date().toISOString();
    const r = await env.DB.prepare(`INSERT INTO articles (lang,title,category,excerpt,body,status,published_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`)
      .bind(a.lang, a.title, a.category, a.excerpt, a.body, a.status, a.published_at, now, now).first();
    return json({ id: r.id, body: a.body });
  }
  const m = path.match(/^\/api\/articles\/(\d+)$/);
  if (m) {
    const id = +m[1];
    if (method === 'GET') {
      const a = await env.DB.prepare(`SELECT * FROM articles WHERE id=?`).bind(id).first();
      return a ? json(a) : json({ error: 'not_found' }, 404);
    }
    if (method === 'PUT') {
      const a = await cleanArticle((await readBody(req)) || {});
      if (!a.title) return json({ error: 'title_required' }, 400);
      const r = await env.DB.prepare(`UPDATE articles SET lang=?,title=?,category=?,excerpt=?,body=?,status=?,published_at=?,updated_at=? WHERE id=?`)
        .bind(a.lang, a.title, a.category, a.excerpt, a.body, a.status, a.published_at, new Date().toISOString(), id).run();
      return r.meta.changes ? json({ id, body: a.body }) : json({ error: 'not_found' }, 404);
    }
    if (method === 'DELETE') {
      await env.DB.prepare(`DELETE FROM articles WHERE id=?`).bind(id).run();
      return json({ ok: true });
    }
  }
  return json({ error: 'not_found' }, 404);
}

/* ---------- router ---------- */
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (url.hostname === 'www.elkhalifiabdelkrim.com') return Response.redirect(`${SITE}${p}${url.search}`, 301); // one canonical host
    // static files (css, images, admin app) never touch the database
    if (p.startsWith('/admin/')) {
      const r = await env.ASSETS.fetch(req);
      const h = new Headers(r.headers);
      h.set('x-robots-tag', 'noindex, nofollow'); h.set('cache-control', 'no-cache'); h.set('x-frame-options', 'DENY');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (p === '/google9ee534251431dca0.html') return new Response('google-site-verification: google9ee534251431dca0.html', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (/\.(css|js|webp|jpg|png|svg|ico|txt|woff2?|webmanifest)$/.test(p)) return env.ASSETS.fetch(req);
    try {
      await init(env.DB);
      if (p === '/api/hit' && req.method === 'POST') { const bodyText = (await req.text()).slice(0, 2000); ctx.waitUntil(recordHit(req, env, bodyText).catch((e) => console.error('hit', e))); return new Response(null, { status: 204 }); }
      if (p.startsWith('/api/')) return await api(req, env, p);
      if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
      const page = (key, r) => r; // visits are counted by the page beacon (/api/hit)
      if (p === '/index.html') return Response.redirect(`${url.origin}/${url.search}`, 301);
      if (p === '/fr.html' || p === '/fr/') return Response.redirect(`${url.origin}/fr${url.search}`, 301);
      if (p === '/') return page('/', await homePage(env, req, 'ar'));
      if (p === '/fr') return page('/fr', await homePage(env, new Request(new URL('/fr', req.url), req), 'fr'));
      let sm;
      if ((sm = p.match(/^\/(fr\/)?avocat-casablanca\/([a-z-]+)\/?$/))) return await areaPage(env, req, sm[1] ? 'fr' : 'ar', sm[2]);
      if ((sm = p.match(/^\/(fr\/)?avocat-maroc\/?$/))) return await marocPage(env, req, sm[1] ? 'fr' : 'ar');
      if (p === '/articles' || p === '/articles/') return page('/articles', await listPage(env, req, 'ar'));
      if (p === '/articles/fr' || p === '/articles/fr/') return page('/articles/fr', await listPage(env, req, 'fr'));
      const m = p.match(/^\/articles\/(\d+)\/?$/);
      if (m) return page('/articles/' + m[1], await articlePage(env, req, +m[1]));
      if (p === '/article.html') return Response.redirect(`${url.origin}/articles/1`, 301);
      if (p === '/sitemap.xml') return await sitemap(env);
      if (p === '/admin') return Response.redirect(`${url.origin}/admin/`, 301);
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error(e);
      if (p.startsWith('/api/')) return json({ error: 'server_error' }, 500);
      return env.ASSETS.fetch(req); // never break the public site
    }
  },
};
