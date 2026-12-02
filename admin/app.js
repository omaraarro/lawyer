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
  function todayStr() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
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
    var h = location.hash, m;
    $$('.view').forEach(function (v) { v.hidden = true; });
    if (h === '#/new') openEditor(null);
    else if ((m = h.match(/^#\/edit\/(\d+)$/))) openEditor(+m[1]);
    else { $('#view-list').hidden = false; loadList(); }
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
      .catch(function (e) { if (e.message !== 'session') { toast('Article introuvable', 'err'); location.hash = '#/'; } });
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
    askDelete(ed.id, title.value || 'Sans titre').then(function (ok) { if (ok) { ed.dirty = false; location.hash = '#/'; } });
  });

  /* ---------- start ---------- */
  fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); })
    .then(function (j) { if (j.authed) showApp(); else showLogin(!j.configured); })
    .catch(function () { showLogin(); });
})();
