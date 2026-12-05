(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var state = { items: [], today: '', fStatus: 'all', fLang: 'all', q: '' };
  var ed = { id: null, status: 'draft', lang: 'ar', dirty: false, saving: false };

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtDate(d) { if (!d) return ''; var p = d.slice(0, 10).split('-'); return +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0]; }
  function todayStr() { return new Date(Date.now() + 3600e3).toISOString().slice(0, 10); } // Casablanca time (UTC+1), same as the server
  function api(path, opts) {
    opts = opts || {};
    var h = { 'x-admin': '1' };
    if (opts.body) h['content-type'] = 'application/json';
    return fetch(path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401 && path !== '/api/login') { showLogin(); throw new Error('session'); }
          if (!r.ok) { var e = new Error(j.error || 'error'); e.status = r.status; throw e; }
          return j;
        });
      });
  }
  var toastT;
  function toast(msg, kind) {
    var t = $('#toast'); t.textContent = msg; t.className = 'toast show ' + (kind || '');
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'toast'; }, 2800);
  }
  function modal(o) {
    return new Promise(function (res) {
      var m = $('#modal'), inp = $('#m-input'), ok = $('#m-ok');
      $('#m-title').textContent = o.title; $('#m-text').textContent = o.text || '';
      inp.hidden = !o.input; inp.value = o.value || ''; inp.placeholder = o.placeholder || '';
      ok.textContent = o.ok || 'OK'; ok.className = 'btn ' + (o.danger ? 'danger' : 'primary');
      m.hidden = false; setTimeout(function () { (o.input ? inp : ok).focus(); }, 30);
      function done(v) { m.hidden = true; ok.onclick = $('#m-cancel').onclick = m.onclick = inp.onkeydown = document.onkeydown = null; res(v); }
      ok.onclick = function () { done(o.input ? inp.value.trim() : true); };
      $('#m-cancel').onclick = function () { done(null); };
      m.onclick = function (e) { if (e.target === m) done(null); };
      inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); ok.onclick(); } };
      document.onkeydown = function (e) { if (e.key === 'Escape') done(null); };
    });
  }

  /* ---------- auth ---------- */
  function showLogin(notConfigured) {
    $('#app').hidden = true; $('#login').hidden = false;
    var err = $('#login-err');
    if (notConfigured) {
      err.textContent = 'L\u2019accès administrateur n\u2019est pas encore configuré.';
      err.classList.add('info');
    }
    setTimeout(function () { ($('#user').value ? $('#pw') : $('#user')).focus(); }, 30);
  }
  function showApp() { $('#login').hidden = true; $('#app').hidden = false; route(); }

  $('#login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = this.querySelector('button'), err = $('#login-err');
    btn.disabled = true; err.textContent = ''; err.classList.remove('info');
    api('/api/login', { method: 'POST', body: { username: $('#user').value.trim(), password: $('#pw').value } })
      .then(function () { $('#pw').value = ''; showApp(); })
      .catch(function (x) {
        err.textContent = x.status === 429 ? 'Trop de tentatives. Réessayez dans 15 minutes.'
          : x.status === 503 ? 'Le mot de passe administrateur n’est pas encore configuré.'
          : 'Nom d\u2019utilisateur ou mot de passe incorrect.';
        $('#pw').select();
      })
      .then(function () { btn.disabled = false; });
  });
  $('#logout').addEventListener('click', function () {
    if (!confirmLeave()) return;
    api('/api/logout', { method: 'POST' }).catch(function () {}).then(function () { ed.dirty = false; location.hash = '#/'; showLogin(); });
  });

  $('#pw-eye').addEventListener('click', function () {
    var i = $('#pw'), show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    this.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
    i.focus();
  });

  /* ---------- change password ---------- */
  function closePw() { $('#pw-modal').hidden = true; $('#pw-form').reset(); $('#pw-err').textContent = ''; }
  $('#chpw').addEventListener('click', function () { $('#pw-modal').hidden = false; setTimeout(function () { $('#pw-cur').focus(); }, 30); });
  $('#pw-cancel').addEventListener('click', closePw);
  $('#pw-modal').addEventListener('click', function (e) { if (e.target === this) closePw(); });
  $('#pw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#pw-err'), n = $('#pw-new').value, btn = this.querySelector('[type=submit]');
    if (n.length < 10) { err.textContent = 'Le nouveau mot de passe doit contenir au moins 10 caractères.'; return; }
    if (n !== $('#pw-new2').value) { err.textContent = 'Les deux nouveaux mots de passe ne sont pas identiques.'; return; }
    btn.disabled = true; err.textContent = '';
    api('/api/password', { method: 'POST', body: { current: $('#pw-cur').value, next: n } })
      .then(function () { closePw(); toast('Mot de passe modifié \u2713', 'ok'); })
      .catch(function (x) { if (x.message !== 'session') err.textContent = x.status === 403 ? 'Le mot de passe actuel est incorrect.' : 'La modification a échoué.'; })
      .then(function () { btn.disabled = false; });
  });

  /* ---------- router ---------- */
  var lastHash = location.hash;
  function confirmLeave() { return !ed.dirty || window.confirm('Des modifications ne sont pas enregistrées. Quitter quand même ?'); }
  window.addEventListener('hashchange', function () {
    if (ed.dirty && !/^#\/(edit|new)/.test(location.hash) && !confirmLeave()) { history.replaceState(null, '', lastHash); return; }
    if (!/^#\/(edit|new)/.test(location.hash)) ed.dirty = false;
    route();
  });
  window.addEventListener('beforeunload', function (e) { if (ed.dirty) { e.preventDefault(); e.returnValue = ''; } });
  function route() {
    lastHash = location.hash;
    var h = location.hash, m, tab;
    $$('.view').forEach(function (v) { v.hidden = true; });
    closeAppt();
    if (h === '#/new') { openEditor(null); tab = 'articles'; }
    else if ((m = h.match(/^#\/edit\/(\d+)$/))) { openEditor(+m[1]); tab = 'articles'; }
    else if (h === '#/articles') { $('#view-list').hidden = false; loadList(); tab = 'articles'; }
    else if (h === '#/demandes') { $('#view-demandes').hidden = false; loadRequests(); tab = 'demandes'; }
    else if (h === '#/agenda' || h === '#/agenda/new') { $('#view-agenda').hidden = false; loadAgenda(h === '#/agenda/new'); tab = 'agenda'; }
    else if (h === '#/cabinet') { $('#view-cabinet').hidden = false; loadSettings(); tab = 'cabinet'; }
    else { $('#view-home').hidden = false; loadHome(); tab = 'home'; }
    $$('#tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.r === tab); });
    document.body.classList.toggle('editing', !$('#view-edit').hidden);
    window.scrollTo(0, 0);
  }

  /* ---------- list ---------- */
  function isScheduled(a) { return a.status === 'published' && a.published_at > (state.today || todayStr()); }
  function loadList() {
    $('#list').innerHTML = '<div class="empty"><span class="spinner"></span></div>';
    api('/api/articles').then(function (j) {
      state.items = j.items; state.today = j.today; renderList(); fillCats();
    }).catch(function (e) { if (e.message !== 'session') $('#list').innerHTML = '<div class="empty">Impossible de charger les articles.</div>'; });
  }
  function fillCats() {
    var seen = {}, html = '';
    state.items.forEach(function (a) { if (a.category && !seen[a.category]) { seen[a.category] = 1; html += '<option value="' + esc(a.category) + '">'; } });
    $('#cats').innerHTML = html;
  }
  function renderList() {
    var it = state.items, c = { pub: 0, draft: 0, ar: 0, fr: 0 };
    it.forEach(function (a) { c[a.status === 'published' ? 'pub' : 'draft']++; c[a.lang]++; });
    $('#s-pub').textContent = c.pub; $('#s-draft').textContent = c.draft; $('#s-ar').textContent = c.ar; $('#s-fr').textContent = c.fr;
    var q = state.q.toLowerCase();
    var rows = it.filter(function (a) {
      return (state.fStatus === 'all' || a.status === state.fStatus) && (state.fLang === 'all' || a.lang === state.fLang) &&
        (!q || (a.title + ' ' + (a.category || '')).toLowerCase().indexOf(q) >= 0);
    });
    if (!it.length) {
      $('#list').innerHTML = '<div class="empty"><svg class="empty-ic"><use href="#i-doc"/></svg><b>Aucun article pour le moment</b><p class="muted">Écrivez votre premier article : il apparaîtra sur le site dès sa publication.</p><a class="btn primary" href="#/new"><svg><use href="#i-plus"/></svg>Nouvel article</a></div>';
      return;
    }
    if (!rows.length) { $('#list').innerHTML = '<div class="empty">Aucun article ne correspond à ces filtres.</div>'; return; }
    $('#list').innerHTML = rows.map(function (a) {
      var st = isScheduled(a) ? '<span class="pill sched">Programmé</span>' : a.status === 'published' ? '<span class="pill pub">Publié</span>' : '<span class="pill draft">Brouillon</span>';
      return '<div class="row">' +
        '<a class="row-main" href="#/edit/' + a.id + '"><span class="lang-chip ' + a.lang + '">' + (a.lang === 'ar' ? 'ع' : 'Fr') + '</span>' +
        '<span class="row-text"><b dir="auto">' + esc(a.title) + '</b><small class="muted">' + (a.category ? '<span dir="auto">' + esc(a.category) + '</span> · ' : '') + fmtDate(a.published_at) + '</small></span></a>' +
        st +
        '<span class="row-actions">' +
        '<a class="icon-btn" href="#/edit/' + a.id + '" title="Modifier" aria-label="Modifier"><svg><use href="#i-edit"/></svg></a>' +
        '<a class="icon-btn" href="/articles/' + a.id + '" target="_blank" rel="noopener" title="Voir sur le site" aria-label="Voir"><svg><use href="#i-eye"/></svg></a>' +
        '<button class="icon-btn del" data-id="' + a.id + '" title="Supprimer" aria-label="Supprimer"><svg><use href="#i-trash"/></svg></button>' +
        '</span></div>';
    }).join('');
  }
  $('#list').addEventListener('click', function (e) {
    var b = e.target.closest('.del'); if (!b) return;
    var a = state.items.filter(function (x) { return x.id === +b.dataset.id; })[0];
    askDelete(a.id, a.title).then(function (ok) { if (ok) loadList(); });
  });
  function seg(id, key, cb) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      $$('button', this).forEach(function (x) { x.classList.toggle('on', x === b); });
      state[key] = b.dataset.v; cb && cb(b.dataset.v);
    });
  }
  seg('#f-status', 'fStatus', renderList);
  seg('#f-lang', 'fLang', renderList);
  $('#q').addEventListener('input', function () { state.q = this.value.trim(); renderList(); });

  function askDelete(id, title) {
    return modal({ title: 'Supprimer cet article ?', text: '« ' + title + ' » sera supprimé définitivement du site. Cette action est irréversible.', ok: 'Supprimer', danger: true })
      .then(function (ok) {
        if (!ok) return false;
        return api('/api/articles/' + id, { method: 'DELETE' }).then(function () { toast('Article supprimé'); return true; })
          .catch(function () { toast('La suppression a échoué', 'err'); return false; });
      });
  }

  /* ---------- editor ---------- */
  var body = $('#body'), title = $('#title');
  function setLang(l) {
    ed.lang = l;
    $$('#lang button').forEach(function (x) { x.classList.toggle('on', x.dataset.v === l); });
    var dir = l === 'ar' ? 'rtl' : 'ltr';
    [body, title, $('#excerpt'), $('#category')].forEach(function (el) { el.dir = dir; });
    body.dataset.ph = l === 'ar' ? 'ابدأ كتابة المقال هنا…' : 'Commencez à écrire votre article ici…';
    title.placeholder = l === 'ar' ? 'عنوان المقال' : 'Titre de l’article';
  }
  function setStatus(s) {
    ed.status = s;
    var sched = s === 'published' && $('#date').value > todayStr();
    var p = $('#status-pill');
    p.className = 'pill ' + (sched ? 'sched' : s === 'published' ? 'pub' : 'draft');
    p.textContent = sched ? 'Programmé' : s === 'published' ? 'Publié' : 'Brouillon';
    $('#publish span').textContent = s === 'published' ? 'Mettre à jour' : 'Publier';
    $('#save-draft').textContent = s === 'published' ? 'Repasser en brouillon' : 'Enregistrer le brouillon';
  }
  function setSaveState(t, cls) { var s = $('#save-state'); s.textContent = t; s.className = 'save-state ' + (cls || ''); }
  function markDirty() { if (!ed.dirty) { ed.dirty = true; setSaveState('Modifications non enregistrées', 'warn'); } }
  function updateCounts() {
    var n = (body.innerText.trim().match(/\S+/g) || []).length;
    $('#wc').textContent = n + (n > 1 ? ' mots' : ' mot') + ' · ' + Math.max(1, Math.round(n / 200)) + ' min de lecture';
    $('#ex-count').textContent = $('#excerpt').value.length + ' / 300';
    body.classList.toggle('is-empty', !body.textContent.trim() && !body.querySelector('li,blockquote'));
  }
  function fill(a) {
    ed.id = a.id || null; ed.dirty = false;
    title.value = a.title || ''; body.innerHTML = a.body || '';
    $('#date').value = (a.published_at || todayStr()).slice(0, 10);
    $('#category').value = a.category || ''; $('#excerpt').value = a.excerpt || '';
    setLang(a.lang || 'ar'); setStatus(a.status || 'draft');
    $('#danger').hidden = !ed.id;
    var pv = $('#preview'); pv.hidden = !ed.id; if (ed.id) pv.href = '/articles/' + ed.id;
    setSaveState(ed.id ? (a.updated_at ? 'Enregistré · ' + fmtDate(a.updated_at) : '') : 'Nouvel article');
    updateCounts();
  }
  function openEditor(id) {
    $('#view-edit').hidden = false;
    if (!state.items.length) api('/api/articles').then(function (j) { state.items = j.items; state.today = j.today; fillCats(); }).catch(function () {});
    if (!id) { fill({}); title.focus(); return; }
    setSaveState('Chargement…');
    api('/api/articles/' + id).then(function (a) { fill(a); })
      .catch(function (e) { if (e.message !== 'session') { toast('Article introuvable', 'err'); location.hash = '#/articles'; } });
  }
  [title, $('#category'), $('#excerpt'), $('#date')].forEach(function (el) { el.addEventListener('input', function () { markDirty(); updateCounts(); if (el.id === 'date') setStatus(ed.status); }); });
  body.addEventListener('input', function () { markDirty(); updateCounts(); });
  $('#lang').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && b.dataset.v !== ed.lang) { setLang(b.dataset.v); markDirty(); } });

  // Paste as clean text paragraphs (avoids Word/Google Docs junk)
  body.addEventListener('paste', function (e) {
    var cd = e.clipboardData; if (!cd) return;
    e.preventDefault();
    var text = cd.getData('text/plain') || '';
    var html = text.replace(/\r/g, '').split(/\n{2,}/).map(function (p) { return p.trim() ? '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>' : ''; }).join('');
    document.execCommand('insertHTML', false, html || esc(text));
  });
  title.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } });

  // Formatting toolbar
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (x) {}
  $('#rte-bar').addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
  $('#rte-bar').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var c = b.dataset.cmd; body.focus();
    if (c === 'h2' || c === 'h3' || c === 'p' || c === 'blockquote') {
      var cur = (document.queryCommandValue('formatBlock') || '').toLowerCase();
      document.execCommand('formatBlock', false, cur === c ? 'p' : c);
    } else if (c === 'link') {
      var sel = window.getSelection(), range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      if (!range || range.collapsed) { toast('Sélectionnez d’abord le texte à transformer en lien'); return; }
      modal({ title: 'Ajouter un lien', text: 'Collez l’adresse de la page (https://…)', input: true, placeholder: 'https://', ok: 'Ajouter' }).then(function (url) {
        body.focus(); sel.removeAllRanges(); sel.addRange(range);
        if (!url) return;
        if (!/^(https?:\/\/|mailto:|tel:|\/)/i.test(url)) url = 'https://' + url;
        document.execCommand('createLink', false, url); markDirty();
      });
      return;
    } else document.execCommand(c, false, null);
    markDirty(); updateCounts(); syncToolbar();
  });
  function syncToolbar() {
    var blk = (document.queryCommandValue('formatBlock') || '').toLowerCase();
    $$('#rte-bar button').forEach(function (b) {
      var c = b.dataset.cmd, on = false;
      try {
        if (c === 'bold' || c === 'italic' || c === 'insertUnorderedList' || c === 'insertOrderedList') on = document.queryCommandState(c);
        else if (c === 'h2' || c === 'h3' || c === 'blockquote') on = blk === c;
      } catch (x) {}
      b.classList.toggle('on', on);
    });
  }
  document.addEventListener('selectionchange', function () { if (document.activeElement === body) syncToolbar(); });

  function save(status) {
    if (ed.saving) return;
    var t = title.value.trim();
    if (!t) { toast('Ajoutez un titre avant d’enregistrer', 'err'); title.focus(); return; }
    if (status === 'published' && !body.textContent.trim()) { toast('L’article est vide', 'err'); body.focus(); return; }
    ed.saving = true; setSaveState('Enregistrement…');
    var data = { title: t, body: body.innerHTML, lang: ed.lang, status: status, published_at: $('#date').value, category: $('#category').value, excerpt: $('#excerpt').value };
    var wasNew = !ed.id, before = ed.status;
    api(ed.id ? '/api/articles/' + ed.id : '/api/articles', { method: ed.id ? 'PUT' : 'POST', body: data })
      .then(function (j) {
        ed.id = j.id; ed.dirty = false;
        if (body.innerHTML !== j.body) body.innerHTML = j.body;
        setStatus(status); updateCounts();
        $('#danger').hidden = false; var pv = $('#preview'); pv.hidden = false; pv.href = '/articles/' + ed.id;
        var now = new Date();
        setSaveState('Enregistré à ' + now.getHours() + 'h' + String(now.getMinutes()).padStart(2, '0'), 'ok');
        var sched = status === 'published' && data.published_at > todayStr();
        toast(status === 'published' ? (sched ? 'Article programmé pour le ' + fmtDate(data.published_at) : before === 'published' ? 'Article mis à jour sur le site' : 'Article publié sur le site ✓')
          : before === 'published' ? 'Article retiré du site (brouillon)' : 'Brouillon enregistré', 'ok');
        if (wasNew) { lastHash = '#/edit/' + ed.id; history.replaceState(null, '', lastHash); }
        state.items = [];
      })
      .catch(function (e) {
        if (e.message === 'session') return;
        setSaveState('Non enregistré', 'warn'); toast('L’enregistrement a échoué. Vérifiez votre connexion.', 'err');
      })
      .then(function () { ed.saving = false; });
  }
  $('#publish').addEventListener('click', function () { save('published'); });
  $('#save-draft').addEventListener('click', function () { save('draft'); });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !$('#view-edit').hidden) { e.preventDefault(); save(ed.status); }
  });
  $('#del').addEventListener('click', function () {
    askDelete(ed.id, title.value || 'Sans titre').then(function (ok) { if (ok) { ed.dirty = false; location.hash = '#/articles'; } });
  });

  /* ---------- shared ---------- */
  var DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var KIND = { rdv: 'Rendez-vous', audience: 'Audience', expertise: 'Expertise', autre: 'Autre' };
  function dayLabel(d, t) {
    var dt = new Date(d + 'T12:00:00'), tm = new Date((t || todayStr()) + 'T12:00:00');
    var diff = Math.round((dt - tm) / 864e5);
    var base = DAYS[dt.getDay()] + ' ' + fmtDate(d);
    return diff === 0 ? 'Aujourd’hui · ' + base : diff === 1 ? 'Demain · ' + base : diff === -1 ? 'Hier · ' + base : base.charAt(0).toUpperCase() + base.slice(1);
  }
  function telHref(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('00') === 0) d = d.slice(2); if (d.charAt(0) === '0') d = '212' + d.slice(1); return d; }
  function since(iso) {
    var m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return 'à l’instant'; if (m < 60) return 'il y a ' + m + ' min';
    var h = Math.round(m / 60); if (h < 24) return 'il y a ' + h + ' h';
    var d = Math.round(h / 24); return d === 1 ? 'hier' : 'il y a ' + d + ' jours';
  }
  function setBadge(n) { var b = $('#badge'); b.hidden = !n; b.textContent = n > 99 ? '99+' : n; }
  function contactBtns(name, phone, lang) {
    if (!phone) return '';
    var d = telHref(phone);
    var msg = lang === 'fr' ? 'Bonjour ' + name + ', ici le cabinet de Maître Elkhalifi Abdelkrim, suite à votre demande de rendez-vous.'
      : 'السلام عليكم ' + name + '، معكم مكتب الأستاذ الخليفي عبد الكريم بخصوص طلب الموعد.';
    return '<a class="btn sm" href="tel:+' + d + '"><svg><use href="#i-phone"/></svg>Appeler</a>' +
      '<a class="btn sm wa" href="https://wa.me/' + d + '?text=' + encodeURIComponent(msg) + '" target="_blank" rel="noopener"><svg><use href="#i-wa"/></svg>WhatsApp</a>';
  }
  function apptRow(a, t) {
    return '<button type="button" class="ag-row' + (a.done ? ' done' : '') + '" data-id="' + a.id + '">' +
      '<span class="ag-time">' + (a.time || '—') + '</span>' +
      '<span class="ag-main"><b dir="auto">' + esc(a.title) + '</b><small class="muted">' + KIND[a.kind] + (a.place ? ' · <span dir="auto">' + esc(a.place) + '</span>' : '') + '</small></span>' +
      '<span class="kind k-' + a.kind + '">' + KIND[a.kind] + '</span></button>';
  }

  /* ---------- overview ---------- */
  function loadHome() {
    var now = new Date(), hr = now.getHours();
    $('#hello').textContent = (hr < 18 ? 'Bonjour' : 'Bonsoir') + ' Maître';
    $('#today-l').textContent = dayLabel(todayStr()).replace('Aujourd’hui · ', '').replace(/^./, function (c) { return c.toUpperCase(); });
    api('/api/overview').then(function (o) {
      setBadge(o.new_requests);
      $('#o-req').textContent = o.new_requests;
      $('#o-today').textContent = o.agenda.filter(function (a) { return a.date === o.today; }).length;
      $('#o-arts').textContent = o.articles.published || 0;
      var sum = function (k) { return o.visits.reduce(function (s, v) { return s + (v[k] || 0); }, 0); };
      var vis = sum('visitors'), views = sum('views'), rel = sum('reloads');
      var todayV = (o.visits.filter(function (v) { return v.day === o.today; })[0] || {}).visitors || 0;
      $('#o-visits').textContent = vis;
      $('#o-kpis').innerHTML = [['Visiteurs', vis], ['Aujourd\u2019hui', todayV], ['Pages vues', views], ['Actualisations', rel], ['Pages / visiteur', vis ? (views / vis).toFixed(1).replace('.', ',') : '–']]
        .map(function (k) { return '<div><b>' + k[1] + '</b><span>' + k[0] + '</span></div>'; }).join('');
      var SRC = { google: ['Google', '#4285f4'], facebook: ['Facebook', '#1877f2'], instagram: ['Instagram', '#d62976'], whatsapp: ['WhatsApp', '#25a35a'], direct: ['Accès direct', '#163a74'],
        search: ['Autres moteurs (Bing…)', '#6b7280'], linkedin: ['LinkedIn', '#0a66c2'], tiktok: ['TikTok', '#111'], youtube: ['YouTube', '#e62117'], twitter: ['X (Twitter)', '#111'] };
      var srcs = {}; o.sources.forEach(function (x) { var k = /^site:/.test(x.source) ? 'Autres sites' : x.source; srcs[k] = (srcs[k] || 0) + x.n; });
      var others = o.sources.filter(function (x) { return /^site:/.test(x.source); }).map(function (x) { return x.source.slice(5); }).slice(0, 4);
      var rows = Object.keys(srcs).map(function (k) { return [k, srcs[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
      var stot = rows.reduce(function (s, r) { return s + r[1]; }, 0) || 1;
      $('#o-sources').innerHTML = rows.length ? rows.map(function (r) {
        var k = r[0], meta = SRC[k] || (k === 'Autres sites' ? ['Autres sites', '#b2462a'] : [/^utm:/.test(k) ? 'Campagne « ' + k.slice(4) + ' »' : k, '#8a6d3b']);
        var pct = Math.round(r[1] / stot * 100);
        return '<div class="src"><div class="src-l"><span>' + esc(meta[0]) + (k === 'Autres sites' && others.length ? ' <small class="muted">(' + esc(others.join(', ')) + ')</small>' : '') + '</span><b>' + r[1] + ' <small class="muted">· ' + pct + '%</small></b></div>' +
          '<div class="src-bar"><i style="width:' + Math.max(2, pct) + '%;background:' + meta[1] + '"></i></div></div>';
      }).join('') : '<p class="empty-s">Les sources apparaîtront avec les prochaines visites.</p>';
      // agenda
      var byDay = {}, html = '';
      o.agenda.forEach(function (a) { (byDay[a.date] = byDay[a.date] || []).push(a); });
      Object.keys(byDay).forEach(function (d) { html += '<div class="ag-day"><h4>' + dayLabel(d, o.today) + '</h4>' + byDay[d].map(function (a) { return apptRow(a, o.today); }).join('') + '</div>'; });
      $('#o-agenda').innerHTML = html || '<p class="empty-s">Rien de prévu cette semaine. <a href="#/agenda/new">Ajouter un rendez-vous</a></p>';
      // requests
      $('#o-reqs').innerHTML = o.requests.length ? o.requests.map(function (r) {
        return '<a class="mini-rq" href="#/demandes"><span class="dot ' + r.status + '"></span><span><b dir="auto">' + esc(r.name) + '</b><small class="muted" dir="auto">' + esc(r.topic || '') + ' · ' + since(r.created_at) + '</small></span></a>';
      }).join('') : '<p class="empty-s">Aucune demande en attente. Les demandes du formulaire du site arrivent ici.</p>';
      // chart: 30 days
      var map = {}, mapV = {}; o.visits.forEach(function (v) { map[v.day] = v.visitors; mapV[v.day] = v.views; });
      var days = [], d0 = new Date(o.from + 'T12:00:00');
      for (var i = 0; i < 30; i++) { var d = new Date(d0.getTime() + i * 864e5); var k = d.toISOString().slice(0, 10); days.push({ k: k, n: map[k] || 0, v: mapV[k] || 0 }); }
      var max = Math.max.apply(null, days.map(function (x) { return x.n; }).concat([1]));
      $('#o-chart').innerHTML = days.map(function (x, i) {
        return '<span class="bar' + (x.k === o.today ? ' now' : '') + '" style="height:' + Math.max(2, Math.round(x.n / max * 100)) + '%" title="' + fmtDate(x.k) + ' : ' + x.n + ' visiteur' + (x.n > 1 ? 's' : '') + ', ' + x.v + ' page' + (x.v > 1 ? 's' : '') + ' vue' + (x.v > 1 ? 's' : '') + '"><i>' + (x.n || '') + '</i></span>';
      }).join('') + '<span class="axis"><span>' + fmtDate(days[0].k) + '</span><span>Aujourd’hui</span></span>';
      var names = { '/': 'Accueil (arabe)', '/fr': 'Accueil (français)', '/articles': 'Articles (arabe)', '/articles/fr': 'Articles (français)' };
      $('#o-pages').innerHTML = o.pages.length ? '<h4 class="sub">Pages les plus vues</h4>' + o.pages.map(function (pg) {
        return '<div class="pg"><span dir="auto">' + esc(pg.title || names[pg.path] || pg.path) + '</span><b>' + pg.n + '</b></div>';
      }).join('') : '<p class="empty-s">Les statistiques commencent à partir d’aujourd’hui.</p>';
    }).catch(function () {});
  }
  $('#o-agenda').addEventListener('click', function (e) { var b = e.target.closest('.ag-row'); if (b) location.hash = '#/agenda'; });

  /* ---------- requests ---------- */
  var rq = { items: [], f: 'open' };
  var RS = { new: 'Nouvelle', callback: 'À rappeler', booked: 'RDV fixé', done: 'Traitée' };
  function loadRequests() {
    $('#rq-list').innerHTML = '<div class="card empty"><span class="spinner"></span></div>';
    api('/api/requests').then(function (j) { rq.items = j.items; renderRequests(); }).catch(function () {});
  }
  function renderRequests() {
    setBadge(rq.items.filter(function (r) { return r.status === 'new'; }).length);
    var list = rq.items.filter(function (r) {
      return rq.f === 'all' || (rq.f === 'open' ? (r.status === 'new' || r.status === 'callback') : r.status === rq.f);
    });
    if (!list.length) {
      $('#rq-list').innerHTML = '<div class="card empty"><svg class="empty-ic"><use href="#i-inbox"/></svg><b>' + (rq.f === 'open' ? 'Tout est traité' : 'Aucune demande ici') + '</b><p class="muted">Quand un visiteur remplit le formulaire « Prendre rendez-vous » du site, sa demande apparaît ici.</p></div>';
      return;
    }
    $('#rq-list').innerHTML = list.map(function (r) {
      return '<article class="card rq ' + r.status + '" data-id="' + r.id + '">' +
        '<div class="rq-head"><div><b dir="auto">' + esc(r.name) + '</b><span class="muted small"> · ' + since(r.created_at) + ' · ' + (r.lang === 'fr' ? 'Français' : 'Arabe') + '</span></div>' +
        '<select class="rq-status" aria-label="Statut">' + Object.keys(RS).map(function (k) { return '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + RS[k] + '</option>'; }).join('') + '</select></div>' +
        '<dl class="rq-meta"><div><dt>Téléphone</dt><dd dir="ltr">' + esc(r.phone) + '</dd></div><div><dt>Affaire</dt><dd dir="auto">' + esc(r.topic || '—') + '</dd></div>' +
        '<div><dt>Date souhaitée</dt><dd>' + (r.pref_date ? fmtDate(r.pref_date) : '—') + '</dd></div></dl>' +
        (r.msg ? '<p class="rq-msg" dir="auto">' + esc(r.msg) + '</p>' : '') +
        '<label class="rq-note"><span class="lbl">Note interne</span><textarea rows="1" dir="auto" placeholder="Ex. : rappeler lundi matin" maxlength="1000">' + esc(r.note || '') + '</textarea></label>' +
        '<div class="rq-actions">' + contactBtns(r.name, r.phone, r.lang) +
        '<button class="btn sm primary rq-book"><svg><use href="#i-cal"/></svg>Fixer le RDV</button><span style="flex:1"></span>' +
        '<button class="icon-btn del rq-del" title="Supprimer" aria-label="Supprimer"><svg><use href="#i-trash"/></svg></button></div></article>';
    }).join('');
  }
  seg('#rq-filter', 'rqf', function (v) { rq.f = v; renderRequests(); });
  function rqById(el) { var c = el.closest('.rq'); return c && rq.items.filter(function (r) { return r.id === +c.dataset.id; })[0]; }
  function saveRq(r) { return api('/api/requests/' + r.id, { method: 'PUT', body: { status: r.status, note: r.note } }); }
  $('#rq-list').addEventListener('change', function (e) {
    var r = rqById(e.target); if (!r) return;
    if (e.target.classList.contains('rq-status')) { r.status = e.target.value; saveRq(r).then(function () { toast('Statut : ' + RS[r.status], 'ok'); renderRequests(); }); }
    else if (e.target.tagName === 'TEXTAREA') { r.note = e.target.value; saveRq(r).then(function () { toast('Note enregistrée', 'ok'); }); }
  });
  $('#rq-list').addEventListener('click', function (e) {
    var r = rqById(e.target); if (!r) return;
    if (e.target.closest('.rq-del')) {
      modal({ title: 'Supprimer cette demande ?', text: 'La demande de ' + r.name + ' sera supprimée définitivement.', ok: 'Supprimer', danger: true }).then(function (ok) {
        if (!ok) return;
        api('/api/requests/' + r.id, { method: 'DELETE' }).then(function () { rq.items = rq.items.filter(function (x) { return x !== r; }); renderRequests(); toast('Demande supprimée'); });
      });
    } else if (e.target.closest('.rq-book')) {
      openAppt({ kind: 'rdv', title: r.name, phone: r.phone, date: r.pref_date || todayStr(), place: 'Cabinet', note: r.topic || '', request_id: r.id }, function () { r.status = 'booked'; renderRequests(); });
    }
  });

  /* ---------- agenda ---------- */
  var ag = { items: [], f: 'up', today: '' };
  function loadAgenda(openNew) {
    $('#ag-list').innerHTML = '<div class="card empty"><span class="spinner"></span></div>';
    api('/api/appointments').then(function (j) { ag.items = j.items; ag.today = j.today; renderAgenda(); if (openNew) openAppt({}); }).catch(function () {});
  }
  function renderAgenda() {
    var t = ag.today || todayStr();
    var list = ag.items.filter(function (a) { return ag.f === 'up' ? a.date >= t : a.date < t; });
    if (ag.f === 'past') list.reverse();
    if (!list.length) {
      $('#ag-list').innerHTML = '<div class="card empty"><svg class="empty-ic"><use href="#i-cal"/></svg><b>' + (ag.f === 'up' ? 'Rien de prévu' : 'Aucun événement passé') + '</b><p class="muted">Ajoutez vos rendez-vous clients et vos audiences pour les retrouver ici et sur l’accueil.</p></div>';
      return;
    }
    var byDay = {}, order = [];
    list.forEach(function (a) { if (!byDay[a.date]) { byDay[a.date] = []; order.push(a.date); } byDay[a.date].push(a); });
    $('#ag-list').innerHTML = order.map(function (d) {
      return '<div class="card ag-day' + (d === t ? ' is-today' : '') + '"><h4>' + dayLabel(d, t) + '</h4>' + byDay[d].map(function (a) { return apptRow(a, t); }).join('') + '</div>';
    }).join('');
  }
  seg('#ag-filter', 'agf', function (v) { ag.f = v; renderAgenda(); });
  $('#ag-add').addEventListener('click', function () { openAppt({}); });
  $('#ag-list').addEventListener('click', function (e) {
    var b = e.target.closest('.ag-row'); if (!b) return;
    var a = ag.items.filter(function (x) { return x.id === +b.dataset.id; })[0]; if (a) openAppt(a);
  });

  var apState = null;
  function setKind(k) {
    $$('#ap-kind button').forEach(function (x) { x.classList.toggle('on', x.dataset.v === k); });
    $('#ap-title-l').textContent = k === 'audience' ? 'Affaire / client' : k === 'rdv' ? 'Client' : 'Titre';
    $('#ap-place-l').textContent = k === 'audience' ? 'Tribunal / salle' : 'Lieu';
    apState.kind = k;
  }
  function openAppt(a, after) {
    apState = { id: a.id || null, kind: a.kind || 'rdv', request_id: a.request_id || null, done: a.done || 0, after: after };
    var f = $('#ap-form');
    f.title.value = a.title || ''; f.date.value = a.date || todayStr(); f.time.value = a.time || '';
    f.phone.value = a.phone || ''; f.place.value = a.place || ''; f.note.value = a.note || '';
    setKind(apState.kind);
    $('#ap-title').textContent = a.id ? 'Modifier' : 'Ajouter à l’agenda';
    $('#ap-del').hidden = !a.id; $('#ap-err').textContent = '';
    $('#ap-modal').hidden = false; setTimeout(function () { f.title.focus(); }, 30);
  }
  function closeAppt() { $('#ap-modal').hidden = true; if (location.hash === '#/agenda/new') history.replaceState(null, '', '#/agenda'); }
  $('#ap-kind').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setKind(b.dataset.v); });
  $('#ap-cancel').addEventListener('click', closeAppt);
  $('#ap-modal').addEventListener('click', function (e) { if (e.target === this) closeAppt(); });
  $('#ap-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = this, btn = f.querySelector('[type=submit]');
    var body = { title: f.title.value.trim(), date: f.date.value, time: f.time.value, kind: apState.kind, phone: f.phone.value, place: f.place.value, note: f.note.value, done: apState.done, request_id: apState.request_id };
    if (!body.title || !body.date) { $('#ap-err').textContent = 'Indiquez au moins un nom et une date.'; return; }
    btn.disabled = true;
    api(apState.id ? '/api/appointments/' + apState.id : '/api/appointments', { method: apState.id ? 'PUT' : 'POST', body: body })
      .then(function () {
        var after = apState.after; closeAppt(); toast('Agenda mis à jour ✓', 'ok');
        if (after) after();
        if (!$('#view-agenda').hidden) loadAgenda(); else if (!$('#view-home').hidden) loadHome();
      })
      .catch(function () { $('#ap-err').textContent = 'L’enregistrement a échoué.'; })
      .then(function () { btn.disabled = false; });
  });
  $('#ap-del').addEventListener('click', function () {
    var id = apState.id; closeAppt();
    modal({ title: 'Supprimer de l’agenda ?', ok: 'Supprimer', danger: true }).then(function (ok) {
      if (ok) api('/api/appointments/' + id, { method: 'DELETE' }).then(function () { toast('Supprimé'); loadAgenda(); });
    });
  });

  /* ---------- cabinet settings ---------- */
  var stForm = $('#st-form'), stDirty = false;
  function loadSettings() {
    api('/api/settings').then(function (st) {
      Object.keys(st).forEach(function (k) { var el = stForm.elements[k]; if (!el) return; if (el.type === 'checkbox') el.checked = !!st[k]; else el.value = st[k]; });
      stDirty = false;
    }).catch(function () {});
  }
  stForm.addEventListener('input', function () { stDirty = true; });
  stForm.addEventListener('submit', function (e) { e.preventDefault(); saveSettings(); });
  function saveSettings() {
    var body = {}, btn = $('#st-save');
    $$('input,textarea', stForm).forEach(function (el) { body[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    btn.disabled = true;
    api('/api/settings', { method: 'PUT', body: body })
      .then(function () { stDirty = false; toast('Informations enregistrées ✓ Visibles sur le site dans moins d’une minute.', 'ok'); })
      .catch(function (x) { toast(x.message === 'bad_phone' ? 'Numéro de téléphone invalide' : x.message === 'bad_email' ? 'Adresse e-mail invalide' : 'L’enregistrement a échoué', 'err'); })
      .then(function () { btn.disabled = false; });
  }
  $('#st-save').addEventListener('click', saveSettings);

  /* ---------- start ---------- */
  fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); })
    .then(function (j) { if (j.authed) showApp(); else showLogin(!j.configured); })
    .catch(function () { showLogin(); });
})();
