// Worker for elkhalifiabdelkrim.com
// - Serves the static site (assets) and injects the latest articles into the home pages.
// - Renders article pages from the D1 database: /articles, /articles/fr, /articles/:id
// - Admin API for the dashboard (/admin): password login, create/edit/publish articles.
// Admin login: username ADMIN_USER + PBKDF2 hash ADMIN_HASH (wrangler.jsonc vars); password changeable from the dashboard.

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
        by: 'Maître Elkhalifi Abdelkrim', read: 'Lecture :', min: 'min', book: 'Prendre rendez-vous', home: '/fr.html',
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
const today = () => new Date().toISOString().slice(0, 10);
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS articles (id INTEGER PRIMARY KEY AUTOINCREMENT, lang TEXT NOT NULL, title TEXT NOT NULL, category TEXT DEFAULT '', excerpt TEXT DEFAULT '', body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', published_at TEXT, created_at TEXT, updated_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT, ts INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`),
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
async function shell(env, req, lang) {
  const res = await env.ASSETS.fetch(new Request(new URL(lang === 'fr' ? '/fr' : '/', req.url)));
  let t = await res.text();
  t = t.replace(/<script>\n\/\* Language:[\s\S]*?<\/script>\n/, '')               // no auto language redirect on article pages
       .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
       .replace(/<link rel="alternate" hreflang[^>]*>\n/g, '')
       .replace(/(<a [^>]*?)href="#(?!main")/g, `$1href="${T[lang].home}#`)
       .replace(/href="\.\/"/g, 'href="/"').replace(/href="fr\.html"/g, 'href="/fr.html"')
       .replace(/(src|srcset|href)="(img|styles)/g, '$1="/$2').replace(/, img\//g, ', /img/');
  return t;
}
function fill(t, { title, desc, canonical, main, extraHead = '' }) {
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
async function homePage(env, req, lang) {
  const res = await env.ASSETS.fetch(req);
  if (!res.ok || !(res.headers.get('content-type') || '').includes('text/html')) return res;
  let t = await res.text();
  const items = await latest(env, lang, 3);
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
  const ld = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline: a.title, datePublished: (a.published_at || '').slice(0, 10), dateModified: (a.updated_at || '').slice(0, 10), inLanguage: lang, author: { '@type': 'Person', name: L.by } }).replace(/</g, '\\u003c')}</script>`;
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
  const t = fill(await shell(env, req, lang), { title: `${a.title} | ${L.by}`, desc, canonical: `${SITE}/articles/${a.id}`, main, extraHead: ld + (preview ? '<meta name="robots" content="noindex">' : '') });
  return html(t, 200, preview ? { 'x-robots-tag': 'noindex' } : {});
}
async function notFound(env, req) {
  const r = await env.ASSETS.fetch(new Request(new URL('/404.html', req.url)));
  return r.ok ? new Response(r.body, { status: 404, headers: r.headers }) : new Response('Not found', { status: 404 });
}
async function sitemap(env) {
  const r = await env.DB.prepare(`SELECT id,updated_at FROM articles WHERE status='published' AND published_at<=?`).bind(today()).all();
  const urls = ['/', '/fr.html', '/articles', '/articles/fr'].map((u) => `<url><loc>${SITE}${u}</loc></url>`)
    .concat((r.results || []).map((a) => `<url><loc>${SITE}/articles/${a.id}</loc><lastmod>${(a.updated_at || '').slice(0, 10)}</lastmod></url>`));
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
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
  if (path === '/api/logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
  if (path === '/api/me') return json({ authed: await isAuthed(req, env), configured: !!(env.ADMIN_USER && (await storedHash(env))) });

  if (!(await isAuthed(req, env))) return json({ error: 'unauthorized' }, 401);
  if (method !== 'GET' && req.headers.get('x-admin') !== '1') return json({ error: 'bad_request' }, 400);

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
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    // static files (css, images, admin app) never touch the database
    if (p.startsWith('/admin/')) {
      const r = await env.ASSETS.fetch(req);
      const h = new Headers(r.headers);
      h.set('x-robots-tag', 'noindex, nofollow'); h.set('cache-control', 'no-cache'); h.set('x-frame-options', 'DENY');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (/\.(css|js|webp|jpg|png|svg|ico|txt|woff2?)$/.test(p)) return env.ASSETS.fetch(req);
    try {
      await init(env.DB);
      if (p.startsWith('/api/')) return await api(req, env, p);
      if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
      if (p === '/' || p === '/index.html') return await homePage(env, req, 'ar');
      if (p === '/fr.html' || p === '/fr') return await homePage(env, req, 'fr');
      if (p === '/articles' || p === '/articles/') return await listPage(env, req, 'ar');
      if (p === '/articles/fr' || p === '/articles/fr/') return await listPage(env, req, 'fr');
      const m = p.match(/^\/articles\/(\d+)\/?$/);
      if (m) return await articlePage(env, req, +m[1]);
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
