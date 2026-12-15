// 手帳アプリ：1日の画面（Phase 1 手順1。見るだけ）
// このファイルは GitHub で公開される。合言葉・URL・予定の中身はここに書かない。
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var DAY_FROM = 7 * 60, DAY_TO = 22 * 60;   // 空き時間を数える時間帯
  var PX = 80 / 60;                          // 1分の高さ（15分＝20px）
  var KEY_URL = 'techou.gasUrl', KEY_TOKEN = 'techou.token';   // 確認ページと同じ場所

  var memory = {};
  function load(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return memory[k] || ''; } }
  function keep(k, v) { try { localStorage.setItem(k, v); } catch (e) { memory[k] = v; } }

  var date = Core.now().date, shown = null, request = 0, loadedAt = 0, scrolled = false;

  function el(cls, text, parent) {
    var e = document.createElement('div'); e.className = cls;
    if (text) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  /* ---------- GAS を呼ぶ ---------- */
  function send(body) {
    if (window.TECHOU_TRANSPORT) return window.TECHOU_TRANSPORT(JSON.stringify(body));   // 試験画面用
    return fetch(load(KEY_URL), {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body), redirect: 'follow', credentials: 'omit'
    }).then(function (res) { return res.json(); });
  }

  function ready() { return window.TECHOU_TRANSPORT || (load(KEY_URL) && load(KEY_TOKEN)); }

  function refresh() {
    $('label').textContent = Core.dateLabel(date);
    $('date').value = date;
    $('message').textContent = '';
    if (shown !== date) clear();             // 別の日の予定を残さない
    if (!ready()) { $('summary').textContent = ''; openSettings(true); return; }
    var mine = ++request, want = date;
    $('day').classList.add('loading');
    $('summary').textContent = '読み込み中…';
    send({ token: load(KEY_TOKEN), action: 'getDay', date: want }).then(function (r) {
      if (mine !== request) return;          // 途中で別の日に移ったら捨てる
      if (!r.ok) throw new Error(/知らない命令/.test(r.error) ? 'GAS が古いままです。Code.gs を貼り直して、新バージョンでデプロイしてください' : r.error);
      loadedAt = Date.now(); shown = want;
      render(r);
      $('day').classList.remove('loading');
    }).catch(function (e) {
      if (mine !== request) return;
      clear();
      $('day').classList.remove('loading');
      $('summary').textContent = '';
      $('message').textContent = '予定を読めませんでした：' + (e instanceof TypeError || e instanceof SyntaxError ? '通信できないか、GAS の返事が読めません。電波とつなぎ先（⚙）を確かめてください' : e.message);
    });
  }

  function clear() { shown = null; $('allday').textContent = ''; $('timeline').textContent = ''; $('timeline').style.height = ''; }

  /* ---------- 表示 ---------- */
  function render(r) {
    clear(); shown = r.date;
    var main = [], side = [];
    function take(list, kind, into) {
      (list || []).forEach(function (ev) {
        var title = (kind === 'fixed' ? '🔒' : '') + ev.title;
        if (ev.allDay) { el(kind, title, $('allday')).title = ev.calendar || ''; return; }
        var s = Core.span(ev, r.date);
        var seen = Math.max(s.end, s.start + 15);   // 短い予定も15分の高さで見せる
        into.push({ start: s.start, end: seen, real: s, kind: kind, title: title, calendar: ev.calendar });
      });
    }
    take(r.fixed, 'fixed', main); take(r.blocks, 'block', main); take(r.others, 'other', side);

    var first = DAY_FROM, last = DAY_TO;
    main.concat(side).forEach(function (x) { first = Math.min(first, x.start); last = Math.max(last, x.end); });
    first = Math.floor(first / 60) * 60; last = Math.ceil(last / 60) * 60;

    var line = $('timeline');
    line.style.height = (last - first) * PX + 'px';
    for (var h = first; h <= last; h += 60) {
      var row = el('hour', '', line); row.style.top = (h - first) * PX + 'px';
      var t = document.createElement('span'); t.textContent = Core.hm(h); row.appendChild(t);
    }
    var area = el('area' + (side.length ? ' narrow' : ''), '', line);

    function place(node, a, b) { node.style.top = (a - first) * PX + 1 + 'px'; node.style.height = (b - a) * PX - 2 + 'px'; }
    function draw(items, box) {
      Core.lanes(items).forEach(function (x) {
        var tall = (x.end - x.start) * PX;
        var n = el('ev ' + x.kind + (tall < 36 ? ' short' : tall < 44 ? ' mid' : ''), '', box);
        var time = document.createElement('time');
        time.textContent = Core.hm(x.real.start) + '–' + Core.hm(x.real.end);
        n.appendChild(time); n.appendChild(document.createTextNode(x.title));
        n.tabIndex = 0; n.setAttribute('role', 'button');
        n.onclick = function () { detail(x.title, time.textContent + '（' + Core.duration(x.real.end - x.real.start) + '）', x); };
        n.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); n.click(); } };
        place(n, x.start, x.end);
        n.style.left = 100 * x.lane / x.lanes + '%'; n.style.width = 'calc(' + 100 / x.lanes + '% - 2px)';
      });
    }
    var free = Core.gaps(main.map(function (x) { return x.real; }), DAY_FROM, DAY_TO);
    var total = 0;
    free.forEach(function (g) {
      total += g.end - g.start;
      place(el('gap', '空き ' + Core.duration(g.end - g.start), area), g.start, g.end);
    });
    draw(main, area);
    if (side.length) draw(side, el('area side', '', line));

    $('summary').textContent = '空き 合計 ' + Core.duration(total) + '（7:00〜22:00）';
    var notes = (r.warnings || []).slice();
    if (r.blocks === null) notes.push('ブロック用のカレンダー「手帳ブロック（テスト）」が見つかりません');
    $('message').textContent = notes.join('\n');

    line.dataset.first = first; line.dataset.last = last;
    drawNow();
    var now = line.querySelector('.now');
    if (now && !scrolled) { scrolled = true; window.scrollTo(0, now.getBoundingClientRect().top + window.scrollY - window.innerHeight / 3); }
  }

  function detail(title, time, x) {
    var kinds = { fixed: '動かせない予定（固定）', block: '動かせる予定（ブロック）', other: '見るだけの予定' };
    $('dTitle').textContent = title;
    $('dText').textContent = time + '\n' + kinds[x.kind] + (x.calendar ? '：' + x.calendar : '');
    $('detail').showModal();
  }

  function drawNow() {
    var line = $('timeline'), old = line.querySelector('.now'), n = Core.now();
    if (old) old.remove();
    if (shown !== n.date || n.minute < line.dataset.first || n.minute > line.dataset.last) return;
    el('now', '', line).style.top = (n.minute - line.dataset.first) * PX + 'px';
  }

  /* ---------- 操作 ---------- */
  function go(d) { date = d; refresh(); }
  $('prev').onclick = function () { go(Core.addDays(date, -1)); };
  $('next').onclick = function () { go(Core.addDays(date, 1)); };
  $('today').onclick = function () { scrolled = false; go(Core.now().date); };
  $('reload').onclick = refresh;
  $('date').onchange = function () { if (this.value) go(this.value); else this.value = date; };
  $('date').onclick = function () { try { this.showPicker(); } catch (e) { /* 使えないブラウザはそのまま */ } };

  function openSettings(open) {
    $('settings').hidden = !open; $('gear').setAttribute('aria-expanded', String(open));
    if (open) { $('url').value = load(KEY_URL); $('token').value = load(KEY_TOKEN); $('saveMsg').textContent = ''; window.scrollTo(0, 0); }
  }
  $('gear').onclick = function () { openSettings($('settings').hidden); };
  $('save').onclick = function () {
    var url = $('url').value.trim(), token = $('token').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
      $('saveMsg').textContent = 'URL の形が違います。https://script.google.com/macros/s/…/exec の形にしてください'; return;
    }
    if (!token) { $('saveMsg').textContent = '合言葉を入れてください'; return; }
    keep(KEY_URL, url); keep(KEY_TOKEN, token);
    openSettings(false); refresh();
  };

  // 開き直したとき、1分以上たっていたら読み直す
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && ready() && Date.now() - loadedAt > 60000) refresh();
  });
  setInterval(drawNow, 60000);
  refresh();
})();
