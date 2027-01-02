// 手帳アプリ：1日と週の画面（Phase 1：手帳の基本）
// このファイルは GitHub で公開される。合言葉・URL・予定の中身はここに書かない。
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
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

  var view = load('techou.view'), week = view === 'week', month = view === 'month';
  var prefs = null;                          // 種類と色・時間帯（GAS から届く）

  function keyNow() { return week ? 'w' + Core.weekStart(date) : month ? 'm' + date.slice(0, 7) : date; }

  function refresh() {
    var from = week ? Core.weekStart(date) : date, key = keyNow();
    $('label').textContent = week ? Core.dateLabel(from).replace(/（.*/, '') + '〜' + Core.dateLabel(Core.addDays(from, 6)).replace(/（.*/, '') : month ? Number(date.slice(0, 4)) + '年' + Number(date.slice(5, 7)) + '月' : Core.dateLabel(date) + (moonMark(date) ? ' ' + moonMark(date) : '');
    $('date').value = date;
    $('toDay').setAttribute('aria-pressed', String(!week && !month)); $('toWeek').setAttribute('aria-pressed', String(week)); $('toMonth').setAttribute('aria-pressed', String(month));
    if (month) $('toMonth').hidden = false;
    $('mMin').hidden = !month; $('summary').hidden = month; document.body.classList.toggle('on-month', month);
    $('prev').setAttribute('aria-label', week ? '前の週' : month ? '前の月' : '前の日'); $('next').setAttribute('aria-label', week ? '次の週' : month ? '次の月' : '次の日');
    $('message').textContent = '';
    if (shown !== key) clear();              // 別の日の予定を残さない
    if (!ready()) { $('summary').textContent = ''; openSettings(true); return; }
    var mine = ++request;
    $('day').classList.add('loading');
    $('summary').textContent = '読み込み中…';
    ask(week ? 'getWeek' : month ? 'getMonth' : 'getDay', { date: from }).then(function (r) {
      if (mine !== request) return;          // 途中で別の日に移ったら捨てる
      if (!(r.api >= 9)) throw new Error(OLD_GAS);
      var fresh = !prefs;
      loadedAt = Date.now(); prefs = r.settings; $('testMark').hidden = !r.test; tasksOn(!!r.tasks);
      helperOn(r.helper);
      if (month) renderMonth(r); else render(r);
      shown = key;
      if (!known) {                          // タスクのアイコンから開いて、はじめて返事が届いたとき
        known = true;
        if (r.tasks) $('tMsg').textContent = held;
        else if (document.body.dataset.start === 'tasks') toast('タスクは、まだつないでいません');
      }
      if (fresh && taskData && !$('tasks').hidden) drawTasks();   // 分類の色を合わせる
      $('day').classList.remove('loading');
    }).catch(function (e) {
      if (mine !== request) return;
      clear();
      $('day').classList.remove('loading');
      $('summary').textContent = '';
      $('message').textContent = '予定を読めませんでした：' + explain(e);
      if (!known) { known = true; if (!$('tasks').hidden) $('tMsg').textContent = held || $('message').textContent; }
    });
  }

  function clear() { shown = null; $('heads').textContent = ''; $('timeline').textContent = ''; $('timeline').style.height = ''; monthData = null; $('month').textContent = ''; $('mDay').hidden = true; }

  /* ---------- 表示 ---------- */
  var MATRIX = ['未分類', '① 緊急で重要', '② 緊急ではないが重要 ⭐', '③ 緊急だが重要ではない', '④ どちらでもない'];
  var MARK = ['未分類', '①', '②', '③', '④'];
  // ②（緊急ではないが重要）は特別扱い。予定のいちばん前に、大きめの⭐を付ける（要件 §4）
  function star(node, mark) {
    if (mark !== 2) return;
    var b = document.createElement('b'); b.className = 'star'; b.textContent = '⭐'; b.setAttribute('aria-hidden', 'true');
    node.insertBefore(b, node.firstChild);
  }

  // マウス・指・キーボードのどれでも押せるようにする
  function press(node, fn) {
    node.tabIndex = 0; node.setAttribute('role', 'button');
    node.onclick = fn;
    node.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  }
  function when(ev) {
    var a = Core.local(ev.start), b = Core.local(ev.end);
    return (a.date === b.date ? Core.hm(a.minute) + '–' + Core.hm(b.minute) : Core.dateLabel(a.date) + Core.hm(a.minute) + ' – ' + Core.dateLabel(b.date) + Core.hm(b.minute)) +
      '（' + Core.duration((Date.parse(ev.end) - Date.parse(ev.start)) / 60000) + '）';
  }
  function shortDate(d) { return Core.dateLabel(d).replace(/（.*/, ''); }
  function allDayText(ev) {
    var last = Core.addDays(ev.end, -1);
    return last > ev.start ? '終日（' + shortDate(ev.start) + '〜' + shortDate(last) + '）' : '終日';
  }
  // 予定ごとに選んだ種類が先。選んでいなければ、名前の言葉から自動で決める。none は「自動で付けない」
  function category(ev) {
    if (ev.mark.category) return prefs.categories.filter(function (c) { return c.id === ev.mark.category; })[0];
    return ev.biz ? undefined : Core.autoCategory(ev.title, prefs.categories) || undefined;
  }
  // 人と関わる予定・タスクか。選んでいなければ、名前の言葉から決める
  function meets(title) { var t = Core.fold(title); return ((prefs && prefs.peopleWords) || []).some(function (w) { var f = Core.fold(w); return f && t.indexOf(f) >= 0; }); }
  // 色相＝種類、濃さ＝マトリックス（要件 §4）
  function paint(node, ev) {
    var c = category(ev);
    node.style.setProperty('--h', c ? c.hue : 0); node.style.setProperty('--c', c ? 1 : 0);
    node.classList.add('m' + (Number(ev.mark.matrix) || 0));
    if (ev.think === 'on') node.classList.add('think');          // 考える時間は、専用の色
    if (ev.biz) node.classList.add('biz', 'biz-' + ev.biz);   // 事業の予定は黄色。迷っているは淡く
  }

  function render(r) {
    clear();
    var days = [], first = prefs.dayFrom, last = prefs.dayTo, total = 0, i;
    for (i = 0; i < r.days; i++) {
      var d = Core.addDays(r.date, i), m = Core.dayModel(r, d, prefs);
      m.date = d; days.push(m); total += m.total;
      m.main.concat(m.side).forEach(function (x) { first = Math.min(first, x.start); last = Math.max(last, x.end); });
    }
    first = Math.floor(first / 60) * 60; last = Math.min(1440, Math.ceil(last / 60) * 60);

    var small = r.days > 1, line = $('timeline'), heads = $('heads');
    var view = { first: first, last: last, px: small ? 0.62 : PX, small: small };
    document.body.classList.toggle('week', small);
    line.style.height = (last - first) * view.px + 'px';
    for (var h = first; h <= last; h += 60) {
      var row = el('hour', '', line); row.style.top = (h - first) * view.px + 'px';
      var t = document.createElement('span'); t.textContent = small ? h / 60 : Core.hm(h); row.appendChild(t);
    }
    days.forEach(function (m, i) {
      var head = el('head' + (m.date === Core.now().date ? ' is-today' : ''), '', heads);
      if (small) {
        var b = el('date', String(Number(m.date.slice(8))), head);
        el('wd', Core.dateLabel(m.date).slice(-2, -1), b);
        el('sum', String(Math.round(m.total / 15) / 4) + 'h', b);
        b.setAttribute('aria-label', Core.dateLabel(m.date) + ' 空き ' + Core.duration(m.total) + '。この日を開く');
        press(b, function () { setView('day', m.date); });
      }
      m.allday.forEach(function (x) {
        var pale = x.kind === 'other' || !!x.ev.free, no = pale ? 0 : Number(x.ev.mark.matrix) || 0;
        var chip = el('chip ' + (pale ? 'other' : x.kind), (no && !(small && no === 2) ? MARK[no] : '') + (x.kind === 'fixed' && !small ? '🔒' : '') + x.ev.title, head);
        if (!pale) { paint(chip, x.ev); star(chip, no); }
        press(chip, function () { detail(x.ev, x.kind, allDayText(x.ev)); });
      });
      var col = el('col', '', line);
      if (small) col.style.marginLeft = 'calc((100% - 22px) / 7 * ' + i + ')';
      column(col, m, view);
    });
    heads.hidden = !heads.querySelector('.chip, .date');

    $('summary').textContent = '空き ' + Core.duration(total);
    var notes = (r.warnings || []).slice();
    if (r.blocks === null) notes.push('動かせる予定を入れるカレンダー「手帳ブロック」が見つかりません');
    $('message').textContent = notes.join('\n');

    var d0 = line.dataset; d0.first = first; d0.last = last; d0.px = view.px; d0.from = r.date; d0.days = r.days;
    drawNow();
    var now = line.querySelector('.now');
    if (now && !small && !scrolled) { scrolled = true; window.scrollTo(0, now.getBoundingClientRect().top + window.scrollY - window.innerHeight / 3); }
  }

  /* ---------- 月の画面（見るだけ。出すのは固定の予定） ---------- */
  var monthData = null;
  [[120, '2時間以上'], [60, '1時間以上'], [180, '3時間以上'], [240, '4時間以上'], [0, 'すべて']].forEach(function (x) { option($('mMin'), x[0], x[1]); });
  $('mMin').value = load('techou.monthMin') || 120; if ($('mMin').selectedIndex < 0) $('mMin').value = 120;
  $('mMin').onchange = function () { keep('techou.monthMin', this.value); if (monthData) drawMonth(); };

  function renderMonth(r) {
    clear(); document.body.classList.remove('week'); monthData = r;
    $('heads').hidden = true; $('summary').textContent = '';
    $('message').textContent = (r.warnings || []).join('\n');
    drawMonth();
  }
  function drawMonth() {
    var box = $('month'), today = Core.now(), weeks = Core.monthModel(monthData, prefs, Number($('mMin').value), today);
    box.textContent = '';
    var names = el('m-wds', '', box); names.setAttribute('aria-hidden', 'true');
    WD.forEach(function (w) { el('', w, names); });
    weeks.forEach(function (week) {
      var row = el('m-week', '', box);
      week.days.forEach(function (d, i) {
        var cell = el('m-cell' + (d.inMonth ? '' : ' out') + (d.date === today.date ? ' is-today' : '') + (d.date === date ? ' is-on' : ''), '', row);
        cell.style.gridColumn = i + 1;
        var top = el('m-top', '', cell); el('m-num', String(Number(d.date.slice(8))), top); if (moonMark(d.date)) el('m-moon', moonMark(d.date), top); if (d.note) el('m-note', d.note, top);
        var lines = el('m-lines', '', cell); d.lines.forEach(function (ev) { paint(el('m-line', '', lines), ev); });
        var foot = el('m-foot', '', cell); el('m-more', d.more ? '+' + d.more : '', foot);
        if (d.room >= 180) el('m-room' + (d.room >= 480 ? ' big' : ''), '空' + Math.floor(d.room / 60) + 'h', foot);
        cell.setAttribute('aria-label', Core.dateLabel(d.date) + ({ full: '、満月', 'new': '、新月' }[Core.moonOn(d.date)] || '') + (d.note ? '、' + d.note : '') + (d.names.length ? '、' + d.names.join('、') : '') + (d.lines.length ? '、毎週などの予定' + d.lines.length + '件' : '') + (d.more ? '、ほか' + d.more + '件' : '') + (d.room >= 180 ? '、続けて' + Math.floor(d.room / 60) + '時間の空き' : ''));
        cell.setAttribute('aria-pressed', String(d.date === date));
        press(cell, function () { pickDay(d.date); });
      });
      week.bars.forEach(function (b) {
        var n = el('m-bar' + (b.before ? ' before' : '') + (b.after ? ' after' : ''), b.ev.title, row), mark = Number(b.ev.mark.matrix) || 0;
        n.style.gridColumn = (b.from + 1) + ' / ' + (b.to + 2); n.style.gridRow = b.lane + 2; n.setAttribute('aria-hidden', 'true');
        paint(n, b.ev); star(n, mark);
      });
    });
    drawDay();
  }
  // 1回押すと下に一覧。同じ日をもう一度押すと、日の画面へ移る
  function pickDay(d) {
    if (placing || (d === date && !$('mDay').hidden)) { setView('day', d); return; }
    if (d.slice(0, 7) !== date.slice(0, 7)) { go(d); return; }   // 薄い色の日は、その月へ移る
    date = d; $('date').value = d; drawMonth();
    var on = $('month').querySelector('.is-on'); if (on) on.focus({ preventScroll: true });
    $('mDay').children[2 in $('mDay').children ? 2 : 1].scrollIntoView({ block: 'nearest' });   // 一覧の1件目が見えるところまで。押した日はなるべく残す
  }
  function drawDay() {
    var box = $('mDay'), m = Core.dayModel(monthData, date, prefs);
    box.textContent = ''; box.hidden = false;
    var head = document.createElement('h2'); head.textContent = Core.dateLabel(date); box.appendChild(head);
    var row = el('row', '', box);
    [['＋ この日に入れる', 'main', function () { edit(null, 'fixed', 9 * 60, 60, date); }], ['日の画面で見る', 'text', function () { setView('day', date); }]].forEach(function (x) {
      var b = document.createElement('button'); b.textContent = x[0]; b.className = x[1]; b.onclick = x[2]; row.appendChild(b);
    });
    var list = m.allday.concat(m.main.concat(m.side).sort(function (a, b) { return a.real.start - b.real.start || a.real.end - b.real.end; }));
    list.forEach(function (x) {
      var pale = x.kind === 'other' || !!x.ev.free, text = x.real ? when(x.ev) : allDayText(x.ev);
      var n = el('m-item', '', box), dot = el('m-dot ' + (pale ? 'other' : x.kind), '', n), body = el('', '', n);
      if (!pale) paint(dot, x.ev);
      el('hwhen', text, body); var name = el('hname', (x.kind === 'fixed' && !pale ? '🔒' : '') + (quietIcon(x.ev) ? quietIcon(x.ev) + ' ' : '') + x.ev.title, body);
      if (!pale) star(name, Number(x.ev.mark.matrix) || 0);
      press(n, function () { detail(x.ev, x.kind, text, x.clash); });
    });
    if (!list.length) el('note', '予定はありません', box);
  }

  // 1日分の列（1日の画面でも週の画面でも同じもの）
  function column(col, m, view) {
    var px = view.px, area = el('area' + (m.side.length ? ' narrow' : ''), '', col);
    function place(node, a, b) {
      var gap = view.small ? 1 : 2;
      node.style.top = (a - view.first) * px + gap / 2 + 'px'; node.style.height = Math.max(2, (b - a) * px - gap) + 'px';
    }
    m.buffers.forEach(function (b) { if (b.start >= view.first && b.end <= view.last) place(el('buffer', '', area), b.start, b.end); });
    m.gaps.forEach(function (g) {
      var text = '空き ' + Core.duration(g.end - g.start), n = el('gap', view.small ? '' : text, area);
      n.setAttribute('aria-label', (view.small ? Core.dateLabel(m.date) : '') + Core.hm(g.start) + 'から ' + text + '。予定を追加');
      press(n, function (e) {                // 押した高さの時刻から始める
        var at = e && e.detail ? g.start + Math.floor((e.clientY - n.getBoundingClientRect().top) / px / 15) * 15 : g.start;
        at = Math.max(g.start, Math.min(at, g.end - 15));
        if (placing) placeAt(at, g.end - at, m.date); else edit(null, 'block', at, Math.min(30, g.end - at), m.date);
      });
      place(n, g.start, g.end);
    });
    function draw(items, box) {
      Core.lanes(items).forEach(function (x) {
        var tall = (x.end - x.start) * px, pale = x.kind === 'other' || !!x.ev.free, mark = Number(x.ev.mark.matrix) || 0;
        var n = el('ev ' + (pale ? 'other' : x.kind) + (view.small ? '' : tall < 36 ? ' short' : tall < 44 ? ' mid' : ''), '', box);
        var span = Core.hm(x.real.start) + '–' + Core.hm(x.real.end);
        if (!pale) paint(n, x.ev);
        if (view.small) {
          n.textContent = pale ? '' : (x.clash.length ? '⚠️' : '') + quietIcon(x.ev) + (mark && mark !== 2 ? MARK[mark] : '') + x.ev.title;   // 週では②は⭐だけ
        } else {
          if (!pale) { var k = document.createElement('i'); k.textContent = (x.clash.length ? '⚠️' : '') + MARK[mark]; n.appendChild(k); }
          var time = document.createElement('time'); time.textContent = x.lanes > 1 && tall < 44 ? Core.hm(x.real.start) : span; n.appendChild(time);   // 重なって細いときは開始だけ
          n.appendChild(document.createTextNode((x.kind === 'fixed' ? '🔒' : '') + (quietIcon(x.ev) ? quietIcon(x.ev) + ' ' : '') + (x.ev.taskId ? '☑ ' : '') + x.ev.title));
        }
        if (!pale) star(n, mark);
        n.setAttribute('aria-label', (view.small ? Core.dateLabel(m.date) : '') + span + ' ' + x.ev.title + (pale ? '' : '、' + (x.kind === 'fixed' ? '動かせない予定' : '動かせる予定') + '、' + MATRIX[mark] + (x.clash.length ? '、ほかの予定と重なっています' : '')));
        press(n, function () { detail(x.ev, x.kind, when(x.ev), x.clash); });
        place(n, x.start, x.end);
        n.style.left = 100 * x.lane / x.lanes + '%'; n.style.width = 'calc(' + 100 / x.lanes + '% - ' + (view.small ? 1 : 2) + 'px)';
        if (!view.small && !pale && x.kind === 'block' && !x.ev.locked && Core.local(x.ev.start).date === m.date) draggable(n, x, m.date, view);
      });
    }
    draw(m.main, area);
    var rest = view.small || placing ? null : restSlot(m);
    if (rest) {
      var g = el('rest', '🌿 昼に休む？', area); g.setAttribute('aria-label', Core.hm(rest.start) + 'から30分、昼に休む時間を入れる');
      press(g, function () { pickRest(rest); }); place(g, rest.start, rest.start + rest.minutes);
    }
    if (m.side.length) draw(m.side, el('area side', '', col));
  }

  /* ---------- 指やマウスで動かす（動かせる予定だけ。15分単位） ---------- */
  var saving = false;
  function draggable(n, x, day, view) {
    var on = false, timer = 0, pointer = null, y0 = 0, scroll0 = 0, at = 0, lastY = 0, skipClick = false;
    var from = Core.local(x.ev.start).minute, len = (Date.parse(x.ev.end) - Date.parse(x.ev.start)) / 60000;
    var time = n.querySelector('time'), text0 = time.textContent, top0 = n.style.top;
    n.classList.add('can-drag');

    function begin() {
      timer = 0;
      if (saving) return;
      on = true; at = from; n.classList.add('dragging');
      if (navigator.vibrate) navigator.vibrate(20);
      requestAnimationFrame(edge);
    }
    function follow() {
      var raw = from + (lastY - y0 + window.scrollY - scroll0) / view.px;
      at = Math.max(view.first, Math.min(view.last - Math.min(len, 60), Math.round(raw / 15) * 15));
      if (Math.abs(raw - from) < 7.5) at = from;   // 少ししか動かしていなければ元の時刻のまま
      n.style.top = (at - view.first) * view.px + 1 + 'px';
      time.textContent = Core.hm(at) + '–' + Core.hm((at + len) % 1440);
    }
    function edge() {                        // 画面の端まで来たら、画面を送る
      if (!on) return;
      var step = lastY < 130 ? -7 : lastY > window.innerHeight - 70 ? 7 : 0;
      if (step && lastY !== y0) { window.scrollBy(0, step); follow(); }
      requestAnimationFrame(edge);
    }
    function stop(save) {
      clearTimeout(timer); timer = 0; pointer = null;
      if (!on) return;
      on = false; n.classList.remove('dragging');
      skipClick = true; setTimeout(function () { skipClick = false; }, 80);
      if (save && at !== from) drop(); else { n.style.top = top0; time.textContent = text0; }
    }
    function put(minute, etag) {
      return ask('updateEvent', { kind: 'block', id: x.ev.id, etag: etag, date: day, time: ('0' + Core.hm(minute)).slice(-5), minutes: len });
    }
    function drop() {
      saving = true; toast('動かしています…');
      put(at, x.ev.etag).then(function (r) {
        toast('動かしました：' + x.ev.title + '（' + Core.hm(at) + 'から）', function () {
          return put(from, r.event.etag).then(function () { go(day); });
        });
      }).catch(function (e) { toast('動かせたか確かめられませんでした：' + explain(e)); })
        .then(function () { saving = false; refresh(); });
    }

    n.addEventListener('pointerdown', function (e) {
      if (e.button || pointer !== null) return;
      pointer = e.pointerId; y0 = lastY = e.clientY; scroll0 = window.scrollY;
      if (e.pointerType === 'mouse') n.setPointerCapture(pointer);
      else timer = setTimeout(begin, 400);   // 指は長押ししてから
    });
    n.addEventListener('pointermove', function (e) {
      if (e.pointerId !== pointer) return;
      lastY = e.clientY;
      if (!on && e.pointerType === 'mouse' && Math.abs(lastY - y0) > 5) begin();
      if (!on && e.pointerType !== 'mouse' && Math.abs(lastY - y0) > 8) { clearTimeout(timer); timer = 0; }
      if (on) follow();
    });
    n.addEventListener('pointerup', function (e) { if (e.pointerId === pointer) stop(true); });
    n.addEventListener('pointercancel', function (e) { if (e.pointerId === pointer) stop(false); });
    n.addEventListener('touchmove', function (e) { if (on) e.preventDefault(); }, { passive: false });
    n.addEventListener('contextmenu', function (e) { if (on || timer) e.preventDefault(); });
    n.addEventListener('click', function (e) { if (skipClick) { skipClick = false; e.stopImmediatePropagation(); } }, true);
    document.addEventListener('keydown', function esc(e) {
      if (!n.isConnected) { document.removeEventListener('keydown', esc); return; }
      if (e.key === 'Escape') stop(false);
    });
  }

  /* ---------- 予定を見る・消す ---------- */
  var OLD_GAS = 'GAS が古いままです。Code.gs を貼り直して、新バージョンでデプロイしてください';
  function explain(e) {
    if (e instanceof TypeError || e instanceof SyntaxError) return '通信できないか、GAS の返事が読めません。電波とつなぎ先（⚙）を確かめてください';
    return e.message;
  }
  function ask(action, data) {
    data.token = load(KEY_TOKEN); data.action = action;
    return send(data).then(function (r) {
      if (!r.ok) throw new Error(/知らない命令/.test(r.error) ? OLD_GAS : r.error);
      return r;
    });
  }
  // 通信している間はボタンを押せなくする（二重に送らない）
  function working(box, on) { box.querySelectorAll('button').forEach(function (b) { b.disabled = on; }); box.dataset.busy = on ? '1' : ''; }
  ['detail', 'editor', 'tEditor', 'finder', 'sender', 'helper', 'thanks', 'night', 'restAsk', 'restPick', 'importer'].forEach(function (id) {
    $(id).addEventListener('cancel', function (e) { if (this.dataset.busy) e.preventDefault(); });
  });

  function plain(html) {
    var body = new DOMParser().parseFromString(html.replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n'), 'text/html').body;
    body.querySelectorAll('a[href]').forEach(function (a) {   // 文字に付いたリンクは、行き先のアドレスも出す
      var to = a.getAttribute('href');
      if (/^https?:/i.test(to) && a.textContent.trim() !== to) a.textContent += ' ' + to + ' ';
    });
    return body.textContent;
  }
  function anchor(x, text, cls) {
    var a = document.createElement('a'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = text;
    if (cls) a.className = cls;
    return a;
  }
  // ビデオ会議のマーク（白い四角に青いカメラ）
  function camera() {
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 26 26'); svg.setAttribute('class', 'cam'); svg.setAttribute('aria-hidden', 'true');
    [['rect', { width: 26, height: 26, rx: 7, fill: '#fff' }], ['rect', { x: 5, y: 8.5, width: 10, height: 9, rx: 2.2, fill: '#1f5fa8' }], ['path', { d: 'M16.2 12 21 9.2v7.6L16.2 14z', fill: '#1f5fa8' }]].forEach(function (p) {
      var n = document.createElementNS(ns, p[0]);
      Object.keys(p[1]).forEach(function (k) { n.setAttribute(k, p[1][k]); });
      svg.appendChild(n);
    });
    return svg;
  }
  // コメントの中のリンクを押せるようにし、上に大きなボタンも並べる（同じ行き先は1つ、5つまで）
  function showComment(text, place) {
    var box = $('dComment'), top = $('dLinks'), seen = {};
    box.textContent = top.textContent = ''; box.hidden = !text;
    function button(x) {
      if (!seen[x.url] && top.children.length < 5) {
        var b = anchor(x, x.label, 'go');
        if (x.video) b.insertBefore(camera(), b.firstChild);
        top.appendChild(b);
      }
      seen[x.url] = true;
    }
    Core.placeLinks(place).forEach(button);
    Core.links(text).forEach(function (x) {
      if (!x.url) { box.appendChild(document.createTextNode(x.text)); return; }
      box.appendChild(anchor(x, x.text)); button(x);
    });
    top.hidden = !top.children.length;
  }
  function hasTags(s) { return /<\/?[a-z][^>]*>/i.test(s); }
  function remindText(ev) {
    var r = ev.reminders;
    if (!r || r.useDefault) return '通知：カレンダーのいつもの設定';
    if (!r.minutes.length) return '通知：なし';
    return '通知：' + r.minutes.map(function (m) {
      if (ev.allDay) { var n = Math.ceil(m / 1440); return (n === 0 ? '当日' : n === 1 ? '前日' : n + '日前') + 'の' + Core.hm(n * 1440 - m); }   // 終日は0時から数える
      return m % 1440 === 0 ? m / 1440 * 24 + '時間前' : m % 60 === 0 ? m / 60 + '時間前' : m + '分前'; }).join('・');
  }

  var open = null;   // いま詳しく見ている予定
  function detail(ev, kind, time, clash) {
    open = { ev: ev, kind: kind };
    var names = { fixed: '🔒 動かせない予定（固定）', block: '動かせる予定（ブロック）', other: '見るだけの予定' };
    var lines = [time, names[kind] + (ev.calendar ? '：' + ev.calendar : '')];
    if (clash && clash.length) lines.push('⚠ 重なっています：' + clash.join('、'));
    if (ev.free) lines.push(ev.free + 'なので、空き時間に数えています');
    if (kind !== 'other') {
      var c = category(ev);
      if (ev.biz) lines.push(ev.biz === 'maybe' ? '出欠：迷っている（時間は空けてあります）' : '出欠：出席予定');
      lines.push('種類：' + (ev.biz ? '事業' : c ? c.name + (ev.mark.category ? '' : '（自動）') : 'なし') + '　マトリックス：' + MATRIX[Number(ev.mark.matrix) || 0]);
      if (ev.think === 'on') lines.push(ev.title === NAP ? '😴 お昼寝。体を休める時間です' : '🌿 考える時間。ひとりで静かに考えるための時間です');
      else if (ev.people === 'on' || (!ev.people && meets(ev.title))) lines.push('人と関わる' + (ev.people ? '' : '（自動）'));
      if (kind === 'fixed' && ev.buffer === 'on' && !ev.free) lines.push('前後に移動・準備時間を' + prefs.buffer + '分ずつ');
      lines.push(remindText(ev));
    }
    if (kind === 'block' && !ev.locked && !week && !month && !ev.allDay) lines.push('スマホは長押し、PC はマウスで、上下に動かせます');
    if (ev.location && !Core.mainLink(ev.location)) lines.push('場所：' + ev.location);
    if (ev.allDay && ev.away === 'on') lines.push('この日は「空きを送る」の文章に入れません');
    if (kind === 'fixed' && ev.month === 'on') lines.push('📅 月の画面に、いつも名前を出します');
    if (ev.repeat && !ev.locked && kind !== 'other') lines.push('', '🔁 繰り返しの予定です。直す・消すのは、この日の分だけです。ほかの日は変わりません');
    if (ev.taskId) lines.push('☑ タスクから置いた予定です。完了は「タスク」の画面で付けます');
    if (ev.biz) lines.push('', '「次は、誰に届ける？」から入った予定です。名前・日時・出欠は、あちらのアプリで直してください' + (prefs.bizUrl ? '' : '（⚙ に URL を入れると、ここから開けます）'));
    if (ev.locked) lines.push('', ev.locked + 'なので、ここでは見るだけです。直すときは Google カレンダーを使ってください');
    $('dTitle').textContent = ev.title;
    $('dText').textContent = lines.join('\n');
    showComment(ev.comment ? (hasTags(ev.comment) ? plain(ev.comment) : ev.comment) : '', ev.location);
    if (ev.biz && prefs.bizUrl) {
      $('dLinks').appendChild(anchor({ url: prefs.bizUrl }, '事業家アプリを開く', 'go biz-go')); $('dLinks').hidden = false;
    }
    $('dError').textContent = '';
    $('dRest').hidden = !(helper && helper.sugo && ev.think === 'on' && !ev.allDay && kind !== 'other' && Core.local(ev.start).date >= Core.SUGO_START && Date.parse(ev.start) <= Date.now());
    $('dEdit').hidden = $('dDelete').hidden = kind === 'other' || !!ev.locked;
    if (ev.biz) $('dDelete').hidden = true;
    $('dEdit').textContent = ev.biz ? '①〜④・準備時間' : ev.repeat ? 'この日だけ直す' : '直す';
    $('dDelete').textContent = ev.repeat ? 'この日だけ消す' : '消す';
    $('dAsk').textContent = ev.repeat ? 'この日の分だけを消しますか？ほかの日の予定は残ります。' : 'この予定を消しますか？';
    confirmDelete(false);
    $('detail').showModal();
  }
  function confirmDelete(on) { $('dNormal').hidden = on; $('dConfirm').hidden = !on; }
  $('dClose').onclick = function () { $('detail').close(); };
  $('dEdit').onclick = function () { $('detail').close(); edit(open.ev, open.kind); };
  $('dCopy').onclick = function () { $('detail').close(); edit(open.ev, open.kind === 'other' ? 'fixed' : open.kind, 0, 0, null, true); };
  $('dDelete').onclick = function () { confirmDelete(true); $('dNo').focus(); };
  $('dNo').onclick = function () { confirmDelete(false); };
  $('dYes').onclick = function () {
    var t = open; working($('detail'), true); $('dError').textContent = '';
    ask('deleteEvent', { kind: t.kind, id: t.ev.id, etag: t.ev.etag }).then(function () {
      $('detail').close();
      toast('消しました：' + t.ev.title, function () {
        return ask('restoreEvent', { kind: t.kind, id: t.ev.id }).then(function () { go(Core.local(t.ev.start).date); });
      });
      refresh();
    }).catch(function (e) { $('dError').textContent = '消せたか確かめられませんでした：' + explain(e); confirmDelete(false); })
      .then(function () { working($('detail'), false); });
  };

  /* ---------- 下に出る知らせと「元に戻す」（最後の1回だけ） ---------- */
  var undo = null;
  function toast(text, fn) {
    undo = fn || null;
    $('undo').hidden = !text; $('undoBtn').hidden = !fn; $('undoText').textContent = text || '';
  }
  $('undoClose').onclick = function () { toast(''); };
  $('undoBtn').onclick = function () {
    var fn = undo; working($('undo'), true); $('undoText').textContent = '戻しています…';
    fn().then(function () { toast(''); }, function (e) { $('undoText').textContent = '戻せませんでした：' + explain(e); })
      .then(function () { working($('undo'), false); });
  };

  /* ---------- 追加・変更 ---------- */
  var draft = null;   // 編集中の予定（ev が無ければ新しい予定）

  function option(box, value, text) { var o = document.createElement('option'); o.value = value; o.textContent = text; box.appendChild(o); }
  function fillStart(minute) {
    var list = [minute]; for (var m = 0; m < 1440; m += 15) if (m !== minute) list.push(m);
    $('eStart').textContent = '';
    list.sort(function (a, b) { return a - b; }).forEach(function (m) { option($('eStart'), m, Core.hm(m)); });
    $('eStart').value = minute;
  }
  function fillLength(minutes) {
    var start = Number($('eStart').value), list = [minutes];
    for (var m = 15; m <= 1440; m += m < 240 ? 15 : 60) if (m !== minutes) list.push(m);
    $('eLen').textContent = '';
    list.sort(function (a, b) { return a - b; }).forEach(function (m) {
      var end = start + m;
      option($('eLen'), m, Core.duration(m) + '（' + (end > 1440 ? '翌日' + Core.hm(end % 1440) : Core.hm(end)) + 'まで）');
    });
    $('eLen').value = minutes;
  }
  $('eStart').onchange = function () { fillLength(Number($('eLen').value)); };

  // 繰り返し（新しく入れるときだけ）。選んだ日付に合わせて、曜日と日を書く
  var WD = '日月火水木金土'.split('');
  function monthEnd(day) { return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10); }
  [1, 2, 3, 4].forEach(function (n) { option($('eEvery'), n, n === 1 ? '毎週' : n + '週間ごと'); });
  WD.forEach(function (w, i) {
    var l = document.createElement('label'), c = document.createElement('input');
    c.type = 'checkbox'; c.value = i; l.appendChild(c); l.appendChild(document.createTextNode(w)); $('eDays').appendChild(l);
    c.onchange = showRule;
  });
  function dayBoxes() { return Array.prototype.slice.call($('eDays').querySelectorAll('input')); }
  var forced = -1;                           // 始まりの日の曜日（外せない）

  function fillRule() {
    var day = $('eDate').value || date, keepRule = $('eRule').value, w = new Date(day + 'T00:00:00Z').getUTCDay(), dom = Number(day.slice(8));
    var rules = [['', 'しない'], ['daily', '毎日']];
    if (w > 0 && w < 6) rules.push(['weekdays', '平日（月〜金）']);
    rules.push(['weekly', '週ごと（曜日）'], ['monthly', '毎月 ' + dom + '日'], ['monthNth', '毎月 第' + Math.ceil(dom / 7) + WD[w] + '曜']);
    if (dom + 7 > Number(monthEnd(day).slice(8))) rules.push(['monthLastWd', '毎月 最後の' + WD[w] + '曜']);
    rules.push(['monthLast', '毎月 最後の日'], ['yearly', '毎年 ' + shortDate(day)]);
    $('eRule').textContent = '';
    rules.forEach(function (x) { option($('eRule'), x[0], x[1]); });
    $('eRule').value = keepRule; if ($('eRule').selectedIndex < 0) $('eRule').value = '';
    // 始まりの日の曜日は必ず入れる。日付を変えたら、前の曜日は外す
    dayBoxes().forEach(function (c, i) { if (i === forced && i !== w) c.checked = false; if (i === w) c.checked = true; c.disabled = i === w; });
    forced = w;
    showRule();
  }
  function showRule() {
    var rule = $('eRule').value, day = $('eDate').value, dom = Number(day.slice(8)), note = '';
    if (rule === 'monthLast' && day && day !== monthEnd(day)) {   // 始まりの日を、その月の最後の日に合わせる
      $('eDate').value = monthEnd(day); fixEnd(); fillRule(); return;
    }
    $('eUntilBox').hidden = !rule; $('eUntil').min = day;
    $('eWeekBox').hidden = rule !== 'weekly' || !!draft.ev;
    if (rule === 'weekly') note = $('eEvery').selectedOptions[0].text + '、' + dayBoxes().filter(function (c) { return c.checked; }).map(function (c) { return WD[c.value]; }).join('・') + '曜日に入ります。';
    if (rule === 'monthly' && dom > 28) note = 'この日がない月には、予定が入りません。';
    if (rule === 'monthNth' && dom > 28) note = '第5' + WD[new Date(day + 'T00:00:00Z').getUTCDay()] + '曜がない月には、予定が入りません。';
    if (rule === 'monthLast') note = '日付を、月の最後の日に合わせました。';
    if (rule === 'yearly' && day.slice(5) === '02-29') note = '2月29日がある年だけに入ります。';
    $('eRuleNote').textContent = draft.ev || !rule ? '' : note + '入れたあとに直せるのは、1日ずつです。全部の回をまとめて変えるときは Google カレンダーを使います。';
  }
  $('eEvery').onchange = showRule;
  $('eRule').onchange = showRule;
  $('eDate').addEventListener('change', function () { if (!draft.ev) fillRule(); fixEnd(); });
  function fixEnd() { $('eEnd').min = $('eDate').value; if ($('eEnd').value < $('eDate').value) $('eEnd').value = $('eDate').value; }
  $('eAll').onchange = function () { fixEnd(); showNote(); };

  function newId() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  // コメントにリンクを貼ったら「場所・リンク」にも入れる。自分で書きかえた場所は、そのままにする
  var autoPlace = '';
  $('eComment').addEventListener('input', function () {
    var link = Core.mainLink(this.value);
    if ($('ePlace').value === autoPlace) $('ePlace').value = link;
    autoPlace = link;
  });
  // 種類の選択肢。名前から自動で決まるときは、いちばん上に「自動：○○」と出す
  function fillCategory(title) {
    var auto = draft.ev && draft.ev.biz ? null : Core.autoCategory(title, prefs.categories);
    $('eCat').textContent = ''; option($('eCat'), '', auto ? '自動：' + auto.name : 'なし');
    prefs.categories.forEach(function (c) { option($('eCat'), c.id, c.name); });
    if (auto || (draft.was && draft.was.category === 'none')) option($('eCat'), 'none', 'なし（自動にしない）');
  }
  $('eTitle').addEventListener('input', function () {   // 名前を書いている間も、自動の種類を出し直す
    var now = $('eCat').value; fillCategory(this.value);
    if (now && !$('eCat').querySelector('option[value="' + now + '"]')) option($('eCat'), now, now === 'none' ? 'なし（自動にしない）' : '（消した種類）');
    $('eCat').value = now;
  });
  function kindNow() { return $('eForm').elements.kind.value; }
  function showNote() {
    var all = $('eAll').checked, fixed = kindNow() === 'fixed', mine = !draft.ev || draft.ev.mark.app === 'techou';
    var turn = !!draft.ev && kindNow() !== draft.kind;   // 固定⇔ブロックの切り替え
    $('eTimes').hidden = all; $('eEndBox').hidden = $('eAwayBox').hidden = !all;
    $('eRemindBox').hidden = !(fixed && !mine && !turn);
    $('eRemindText').textContent = (all ? '通知を前日の20:00にする。' : '通知を3つにする（24時間前・1時間前・15分前）。') + '今の通知と入れ替わります';
    $('eBufferBox').hidden = !fixed || all;
    $('eMonthBox').hidden = !fixed || !(helper && helper.month);
    $('eNote').textContent = !fixed ? (turn ? '動かせる予定に変えると、通知はなくなります。' : '動かせる予定には通知を付けません。') :
      !(mine || turn) ? '' : all ? '通知が1つ付きます（前日の20:00）。' : '通知が3つ付きます（24時間前・1時間前・15分前）。';
  }
  $('eKind').onchange = function () {
    if (draft.ev) $('eBuffer').checked = kindNow() === draft.kind ? draft.was.buffer === 'on' : true;
    showNote();
  };

  // src：もとになる予定（無ければ新しい予定）。copy なら、src の中身を写した新しい予定を作る
  function edit(src, kind, start, minutes, day, copy) {
    var ev = copy ? null : src, all = !!src && src.allDay, mark = (src && src.mark) || {};
    var at = src && !all ? Core.local(src.start) : { date: all ? src.start : day || date, minute: src ? 9 * 60 : start };
    var len = src && !all ? (Date.parse(src.end) - Date.parse(src.start)) / 60000 : src ? 30 : minutes;
    if (copy) { at.minute = Math.floor(at.minute / 15) * 15; len = Math.max(15, Math.min(1440, Math.ceil(len / 15) * 15)); }
    var endDate = all ? Core.addDays(src.end, -1) : at.date, buffer = src ? src.buffer : 'on', comment = (src && src.comment) || '';
    draft = { ev: ev, kind: kind, id: ev ? ev.id : newId(), was: ev && { title: ev.title, date: at.date, endDate: endDate, start: at.minute, len: len, comment: comment, location: ev.location || '', category: mark.category, matrix: mark.matrix, buffer: buffer, away: ev.away, think: ev.think, people: ev.people, month: ev.month } };
    var repeat = !!ev && ev.repeat;
    $('eHead').textContent = copy ? '予定を複製' : repeat ? 'この日だけ直す' : ev ? '予定を直す' : '予定を追加';
    var biz = !!ev && !!ev.biz;              // 事業の予定は、①〜④と準備時間だけを変える
    $('eForm').classList.toggle('only-mark', biz);
    if (biz) $('eHead').textContent = ev.title;
    $('eLead').textContent = biz ? '変えられるのは、①〜④と準備時間だけです。' : copy ? '日付や時間を変えて保存してください。もとの予定はそのまま残ります。' : repeat ? '🔁 繰り返しの予定です。変わるのはこの日だけで、ほかの日は変わりません。' : '';
    $('eKind').hidden = repeat;              // 1回分だけをほかのカレンダーへは移せない
    $('eTitle').value = src ? src.title : '';
    fillCategory(src ? src.title : '');
    if (src && mark.category && mark.category !== 'none' && !category(src)) option($('eCat'), mark.category, '（消した種類）');
    $('eCat').value = mark.category || '';
    $('eMatrix').textContent = ''; MATRIX.forEach(function (t, i) { option($('eMatrix'), i || '', t); });
    $('eMatrix').value = mark.matrix || '';
    $('eBuffer').checked = buffer === 'on'; $('eAway').checked = !!src && src.away === 'on'; $('eMonth').checked = !!src && src.month === 'on';
    $('eThink').checked = !!src && src.think === 'on'; $('eThinkBox').hidden = $('ePeopleBox').hidden = !(helper && helper.night);
    $('ePeople').textContent = ''; [['', '自動（名前の言葉から）'], ['on', '人と関わる'], ['off', '関わらない']].forEach(function (x) { option($('ePeople'), x[0], x[1]); }); $('ePeople').value = (src && src.people) || '';
    $('eBufferText').textContent = '前後に移動・準備時間を' + prefs.buffer + '分ずつ取る';
    $('eForm').elements.kind.value = kind;
    $('eAll').checked = all; $('eAllBox').hidden = !!ev;   // 時刻あり⇔終日は、あとから入れ替えられない
    $('eDate').value = at.date; $('eEnd').value = endDate; fixEnd(); fillStart(at.minute); fillLength(len);
    var rich = hasTags(comment);
    $('eComment').value = rich ? plain(comment) : comment;
    $('ePlace').value = (src && src.location) || ''; autoPlace = Core.mainLink($('eComment').value);
    if (!$('ePlace').value) $('ePlace').value = autoPlace;   // 前に入れた予定も、直して保存すれば通知から開けるようになる
    $('eComment').readOnly = rich && !!ev; $('eCommentNote').hidden = !(rich && ev);
    $('eRemind').checked = false; $('eError').textContent = '';
    $('eRuleBox').hidden = !!ev; $('eRule').textContent = ''; $('eUntil').value = '';
    $('eEvery').value = 1; dayBoxes().forEach(function (c) { c.checked = false; }); fillRule();
    showNote(); openMore();
    $('editor').showModal(); $('editor').scrollTop = 0;
    if (copy) $('eDate').focus(); else if (!ev) $('eTitle').focus();
  }
  // 中に入っているものがあれば、「くわしく」を開いておく
  function openMore() {
    $('eMore').open = $('eForm').classList.contains('only-mark') || !!($('eRule').value || $('eMatrix').value || $('eThink').checked || $('ePeople').value || $('eComment').value || $('ePlace').value || $('eMonth').checked);
  }
  $('eCancel').onclick = function () { $('editor').close(); };

  $('eForm').onsubmit = function (e) {
    e.preventDefault();
    if ($('editor').dataset.busy) return;
    var title = $('eTitle').value.trim(), start = Number($('eStart').value), len = Number($('eLen').value);
    if (!title) { $('eError').textContent = '名前を入れてください'; $('eTitle').focus(); return; }
    var all = $('eAll').checked, endDay = $('eEnd').value || $('eDate').value;
    var day = $('eDate').value, comment = $('eComment').value, was = draft.was;
    var body = { kind: was ? draft.kind : kindNow(), id: draft.id };
    var extra = { location: $('ePlace').value.trim(), category: $('eCat').value, matrix: $('eMatrix').value, buffer: kindNow() === 'fixed' && !all && $('eBuffer').checked ? 'on' : 'off', away: all && $('eAway').checked ? 'on' : 'off' };
    if (helper && helper.night) { extra.think = !all && $('eThink').checked ? 'on' : 'off'; extra.people = $('ePeople').value; }
    if (helper && helper.month) extra.month = kindNow() === 'fixed' && $('eMonth').checked ? 'on' : 'off';
    Object.keys(extra).forEach(function (k) { if (!was || extra[k] !== was[k]) body[k] = extra[k]; });
    if (was && kindNow() !== draft.kind) body.toKind = kindNow();
    if (was) {                               // 変えた項目だけを送る
      body.etag = draft.ev.etag;
      if (title !== was.title) body.title = title;
      if (!$('eComment').readOnly && comment !== was.comment) body.comment = comment;
    } else {
      body.title = title; body.comment = comment;
      if ($('eRule').value) {
        if ($('eUntil').value && $('eUntil').value < day) { $('eError').textContent = '「いつまで」は、始まりの日より後にしてください'; return; }
        body.repeat = $('eRule').value; body.until = $('eUntil').value;
        if (body.repeat === 'weekly') {
          body.every = Number($('eEvery').value);
          body.days = dayBoxes().filter(function (c) { return c.checked; }).map(function (c) { return Number(c.value); });
        }
      }
    }
    if (all) {
      if (endDay < day) { $('eError').textContent = '終わりの日は、始まりの日より後にしてください'; return; }
      if (!was || day !== was.date || endDay !== was.endDate) { body.allDay = true; body.date = day; body.endDate = endDay; }
    } else if (!was || day !== was.date || start !== was.start || len !== was.len) {
      if ((start % 15 && !(was && start === was.start)) || (len % 15 && !(was && len === was.len))) { $('eError').textContent = '日時を変えるときは、開始と長さを15分単位で選んでください'; return; }
      body.date = day; body.time = ('0' + Core.hm(start)).slice(-5); body.minutes = len;
    }
    if ($('eRemind').checked && !$('eRemindBox').hidden) body.remind = true;
    if (draft.task) { body.taskId = draft.task.taskId; body.stepId = draft.task.stepId; }
    if (was && draft.ev.biz) Object.keys(body).forEach(function (k) { if (['kind', 'id', 'etag', 'matrix', 'buffer'].indexOf(k) < 0) delete body[k]; });
    if (was && Object.keys(body).length === 3) { $('editor').close(); return; }   // 何も変えていない
    working($('editor'), true); $('eSave').textContent = '保存中…'; $('eError').textContent = '';
    ask(was ? 'updateEvent' : 'createEvent', body).then(function (r) {
      $('editor').close(); toast('');
      if (body.taskId) {
        stopPlacing(); if (taskData) updateTasks();
        toast('置きました：' + title, function () { return ask('deleteEvent', { kind: body.kind, id: body.id, etag: r.event.etag }).then(function () { refresh(); if (taskData) updateTasks(); }); });
      }
      if (body.repeat) toast('繰り返しで入れました：' + title, function () {
        return ask('cancelSeries', { kind: body.kind, id: body.id, etag: r.event.etag }).then(refresh);
      });
      go(day);
      if (all && $('eAway').checked && (body.away === 'on' || body.allDay)) askRest(title, day, endDay);
    }).catch(function (err) { $('eError').textContent = '保存できたか確かめられませんでした：' + explain(err); })
      .then(function () { working($('editor'), false); $('eSave').textContent = '保存'; });
  };

  $('add').onclick = function () {
    if (!ready() || !prefs) { openSettings(true); return; }
    var n = Core.now(), start = date === n.date ? Math.min(Math.ceil(n.minute / 15) * 15, 1425) : 9 * 60;
    if (placing) placeAt(start, 1440, date); else edit(null, 'block', start, 30);
  };

  /* ---------- タスク（「わたしのタスク」と同じデータ。見る・空きに置く・追加・直す・完了） ---------- */
  var STAGE = [['today', '今日'], ['week', '今週'], ['someday', 'いつか'], ['inbox', '箱']];
  var taskData = null, stage = 'today', placing = null, opened = '';

  function tasksOn(on) {
    if (on === document.body.classList.contains('has-tasks')) return;
    document.body.classList.toggle('has-tasks', on); $('pages').hidden = !on;
    if (!on) showPage('plan');
    layout();
  }
  /* 待たせないために、画面（taskData）を先に変え、保存は押した順に1つずつ裏で送る。
   * server：GAS から届いた最後の中身。全部送り終えたら、画面をこれに合わせる（失敗した分は、ここで元に戻る） */
  var server = null, pending = 0, chain = Promise.resolve(), own = {}, reloadAfter = false, taskTurn = 0;
  function byId(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
  function adopt() { taskData = JSON.parse(JSON.stringify(server)); }
  // 読んでいる間にタスクを変えたら、古い返事は捨てて、送り終えてから読み直す
  function loadTasks() {
    var mine = ++taskTurn;
    return ask('getTasks', {}).then(function (r) {
      if (mine === taskTurn && !pending) { server = r; adopt(); } else if (pending) reloadAfter = true;
      return taskData || r;
    });
  }
  // at：このタスクの、変える前の更新日時。自分が続けて変えたときは、ほかの画面での変更とまちがえないよう、届いた新しい日時に直して送る
  function push(action, body, at) {
    pending++; taskTurn++; showPending();
    var sent = chain.then(function () {
      if (body.at !== undefined && own[body.id] && own[body.id].from === body.at) body.at = own[body.id].to;
      return ask(action, body);
    }).then(function (r) {
      var now = byId(r.tasks, body.id);
      if (now) own[body.id] = { from: at || 0, to: now.at };
      if (!r.placed) r.placed = server.placed;
      server = r; settle(false); return r;
    }, function (e) { settle(true); throw e; });
    chain = sent.catch(function () { /* 失敗しても、次の分は送る */ });
    return sent;
  }
  function settle(failed) {
    pending--; taskTurn++; if (failed) reloadAfter = true;
    if (!pending) {
      adopt(); drawTasks();
      if (reloadAfter) { reloadAfter = false; loadTasks().then(drawTasks).catch(function () { /* 電波がないときは、最後に届いた中身のまま */ }); }
    }
    showPending();
  }
  function showPending() { $('tSaving').textContent = pending ? '保存中…' : ''; }
  window.addEventListener('beforeunload', function (e) { if (pending) { e.preventDefault(); e.returnValue = ''; } });
  // 画面を変えてから送る。name：失敗したときに知らせる名前
  function quick(action, body, at, name, fn) {
    $('tMsg').textContent = ''; fn(taskData); drawTasks();
    return push(action, body, at).catch(function (e) {
      var text = '「' + name + '」を保存できませんでした。画面は元に戻しました：' + explain(e);
      $('tMsg').textContent = text; toast($('tasks').hidden ? text : '');
      throw e;
    });
  }
  function quiet() { /* quick の中で知らせてある */ }
  // known：タスクがつながっているか、返事が届いてわかったか。わかるまでは、タスクを読めなかった知らせを出さずに待つ（held）
  var known = false, held = '';
  function updateTasks() {
    $('tMsg').textContent = '';
    if (!taskData) { $('tList').textContent = ''; el('note', '読み込み中…', $('tList')); }
    return loadTasks().then(drawTasks).catch(function (e) {
      var text = 'タスクを読めませんでした：' + explain(e);
      if (!known) { held = text; return; }
      if (!taskData) $('tList').textContent = '';
      $('tMsg').textContent = text;
    });
  }
  $('tReload').onclick = updateTasks;

  /* ---------- ページをめくる ----------
   * 狭い画面：手帳とタスクのどちらか1枚。左右になでるか、下のボタンで切り替える
   * 広い画面：左右に並べて、両方見せる */
  var wide = window.matchMedia('(min-width: 1000px)'), page = 'plan', scrolls = { plan: 0, tasks: 0 };
  function layout() {
    var on = document.body.classList.contains('has-tasks'), both = on && wide.matches;
    document.body.classList.toggle('both', both);
    document.body.classList.toggle('on-tasks', on && !both && page === 'tasks');
    $('tasks').hidden = !on || (!both && page !== 'tasks');
    $('toPlan').toggleAttribute('aria-current', false); $('toTasks').toggleAttribute('aria-current', false);
    $(page === 'tasks' ? 'toTasks' : 'toPlan').setAttribute('aria-current', 'page');
    if (both && !taskData) updateTasks();
  }
  function showPage(to) {
    if (to === page) return;
    scrolls[page] = window.scrollY; page = to; layout();
    if (!document.body.classList.contains('both')) window.scrollTo(0, scrolls[to]);
    if (to === 'tasks') updateTasks();
  }
  // スマホの「戻る」で、タスクから手帳に戻れるようにする
  function turn(to) {
    if (to === page || !document.body.classList.contains('has-tasks')) return;
    var back = to === 'plan' && history.state && history.state.page === 'tasks';
    showPage(to);
    try { if (to === 'tasks') history.pushState({ page: 'tasks' }, ''); else if (back) history.back(); } catch (e) { /* 使えない環境では、切り替えだけ */ }
  }
  try { history.scrollRestoration = 'manual'; } catch (e) { /* 使えない環境ではそのまま */ }   // 見ていた位置は scrolls で覚える
  window.addEventListener('popstate', function (e) { if (document.body.classList.contains('has-tasks')) showPage(e.state && e.state.page === 'tasks' ? 'tasks' : 'plan'); });
  wide.addEventListener('change', layout);
  $('toPlan').onclick = function () { turn('plan'); };
  $('toTasks').onclick = function () { turn('tasks'); };

  // 左右になでる。縦に動かしたとき、画面の端から始めたとき（スマホの「戻る」）、予定を動かしているときは、めくらない
  var swipe = null;
  document.addEventListener('touchstart', function (e) {
    var t = e.touches[0];
    swipe = e.touches.length === 1 && t.clientX > 28 && t.clientX < window.innerWidth - 28 && !e.target.closest('dialog, input, select, textarea, .undo') ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    var s = swipe, t = e.changedTouches[0]; swipe = null;
    if (!s || document.body.classList.contains('both') || document.querySelector('dialog[open], .dragging') || !$('settings').hidden) return;
    var dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (Date.now() - s.at > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
    turn(dx < 0 ? 'tasks' : 'plan');
  }, { passive: true });
  document.addEventListener('touchcancel', function () { swipe = null; }, { passive: true });

  // タスクの分類 → 手帳の種類。⚙ で選んだもの、なければ同じ名前の種類
  function taskCategory(task) {
    if (!prefs) return null;                 // タスクのアイコンから開いて、設定がまだ届いていないとき
    var id = (prefs.taskCats || {})[task.categoryId], own = taskData.categories.filter(function (c) { return c.id === task.categoryId; })[0];
    return prefs.categories.filter(function (c) { return id ? c.id === id : own && c.name === own.name; })[0] || null;
  }
  function placedText(task, step) {
    var list = taskData.placed.filter(function (p) { return p.taskId === task.id && (!step || p.stepId === step.id); });
    if (!list.length) return '';
    var at = Core.local(list[0].start);
    return (at.date === Core.now().date ? '今日' : shortDate(at.date)) + ' ' + Core.hm(at.minute) + 'に置いてあります' + (list.length > 1 ? '（ほか' + (list.length - 1) + '回）' : '');
  }

  function drawTasks() {
    var today = Core.now().date;
    $('tTabs').textContent = ''; $('tList').textContent = '';
    STAGE.forEach(function (s) {
      var b = document.createElement('button'), n = taskData.tasks.filter(function (t) { return t.stage === s[0]; }).length;
      b.textContent = s[1] + ' ' + n; b.setAttribute('aria-pressed', String(stage === s[0]));
      b.onclick = function () { stage = s[0]; opened = ''; drawTasks(); };
      $('tTabs').appendChild(b);
    });
    var list = taskData.tasks.filter(function (t) { return t.stage === stage; });
    var can = !!taskData.write;              // 古い GAS のときは、見る・置くだけ
    $('tAdd').hidden = !can; $('tNew').placeholder = '「' + STAGE.filter(function (s) { return s[0] === stage; })[0][1] + '」に追加';
    $('tNote').textContent = can ? '○ で完了、名前を押すと直せます。「置く」で手帳の空き時間に入れます。タスクを消すのは「わたしのタスク」で行います。' : '「置く」を押すと、手帳の空き時間に入れられます。追加・完了・変更は「わたしのタスク」で行います。';
    if (!list.length) el('note', 'ここにはタスクがありません。', $('tList'));
    list.forEach(function (t) {
      var due = Core.dueLabel(t.due, today), placed = placedText(t), c = taskCategory(t), own = taskData.categories.filter(function (x) { return x.id === t.categoryId; })[0];
      // 縁取り（要件 §4）：置いてある＝二重線、締切あり＝太い実線、締切なし＝点線
      var box = el('task ' + (placed ? 'is-placed' : due ? 'is-due' : 'is-free'), '', $('tList'));
      box.style.setProperty('--bar', c ? 'oklch(.62 .13 ' + c.hue + ')' : own ? own.color : '#8b908c');
      var left = t.steps.filter(function (s) { return !s.done; });
      var head = el('t-row', '', box);
      if (can) head.appendChild(checkButton(t.title + 'を完了にする', false, function () { finish(t); }));
      var text = el('t-text', '', head), name = el('t-title', t.title, text);
      if (can) { press(text, function () { openTask(t); }); text.setAttribute('aria-label', t.title + 'を直す'); name.classList.add('can-edit'); }
      var info = [own ? own.name : '', t.estimate ? (t.estimate >= 240 ? '半日以上' : Core.duration(t.estimate)) : '', t.system ? '仕組み' : '', t.people ? '人と関わる' : '', t.repeat ? '🔁' : '', t.steps.length ? 'STEP ' + (t.steps.length - left.length) + '/' + t.steps.length : ''].filter(String);
      var sub = el('t-sub', info.join('・'), text);
      if (due) { var d = document.createElement('b'); d.textContent = (info.length ? '　' : '') + due.text; if (due.late) d.className = 'late'; sub.appendChild(d); }
      if (placed) el('t-placed', '📍 ' + placed, text);
      head.appendChild(placeButton(t, null));
      if (left.length) {
        var more = document.createElement('button'); more.className = 'text t-more'; more.textContent = (opened === t.id ? '▲ ' : '▼ ') + (can ? 'STEP を見る（残り' + left.length + '）' : 'STEP を1つだけ置く'); more.setAttribute('aria-expanded', String(opened === t.id));
        more.onclick = function () { opened = opened === t.id ? '' : t.id; drawTasks(); };
        box.appendChild(more);
        if (opened === t.id) (can ? t.steps : left).forEach(function (s) {
          var row = el('t-row t-step' + (s.done ? ' is-done' : ''), '', box);
          if (can) row.appendChild(checkButton(s.text + (s.done ? 'のチェックを外す' : 'を終わりにする'), s.done, function () { checkStep(t, s); }));
          var st = el('t-text', '', row), at = s.done ? '' : placedText(t, s);
          el('', s.text, st); if (at) el('t-placed', '📍 ' + at, st);
          if (!s.done) row.appendChild(placeButton(t, s));
        });
      }
    });
    if (taskData.waiting && stage === 'today') el('note', (taskData.marks ? '' : '🔁 次の') + '出番を待っているタスクが ' + taskData.waiting + ' 件あります。', $('tList'));
  }
  function checkButton(label, done, fn) {
    var b = document.createElement('button'); b.className = 't-check'; b.textContent = done ? '✓' : ''; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', String(done));
    b.onclick = fn; return b;
  }
  // 一覧から外す。戻すときのために、もとの場所を覚えておく
  function takeOut(t) {
    var i = taskData.tasks.indexOf(byId(taskData.tasks, t.id)), kept = JSON.parse(JSON.stringify(t));
    taskData.tasks.splice(i, 1); if (t.repeat) taskData.waiting++;
    return function (d) {
      if (byId(d.tasks, t.id)) return;
      d.tasks.splice(Math.min(i, d.tasks.length), 0, JSON.parse(JSON.stringify(kept))); if (t.repeat) d.waiting = Math.max(0, d.waiting - 1);
    };
  }
  function finish(t) {
    var back;
    quick('completeTask', { id: t.id }, t.at, t.title, function () { back = takeOut(t); }).catch(quiet);
    if (/^ask-/.test(t.id) && helper) { askWords = t.title; openThanks({ kind: 'words' }); $('wNote').textContent = '聞いた結果を、そのまま「もらった言葉」として残せます。なければ閉じてください。'; }
    toast('完了しました：' + t.title + (t.repeat ? '（次の回は、その日になると出ます）' : '') + (t.system ? '（2週間後に「使い心地を聞く」が出ます）' : ''), function () {
      quick('uncompleteTask', { id: t.id }, t.at, t.title, back).catch(quiet); return Promise.resolve();
    });
  }
  function checkStep(t, s) {
    var done = !s.done, back, all = false;
    quick('setStep', { id: t.id, stepId: s.id, done: done }, t.at, s.text, function (d) {
      var x = byId(d.tasks, t.id); all = done && x.steps.every(function (y) { return y.id === s.id || y.done; });
      if (all) back = takeOut(x);            // 戻すと、最後の STEP のチェックも外れた形になる
      else byId(x.steps, s.id).done = done;
    }).catch(quiet);
    toast(all ? 'STEP が全部終わったので、完了にしました：' + t.title : '', all ? function () {
      quick('uncompleteTask', { id: t.id, stepId: s.id }, t.at, t.title, back).catch(quiet); return Promise.resolve();
    } : null);
  }

  // 追加：名前だけで入れる。通信が切れて同じ名前でやり直したときは、同じ id で送る（2つできないように）
  var adding = null;
  $('tAdd').onsubmit = function (e) {
    e.preventDefault();
    var title = $('tNew').value.trim(); if (!title) { $('tNew').focus(); return; }
    var mine = adding && adding.title === title && adding.stage === stage ? adding : { id: newId(), title: title, stage: stage };
    adding = null; $('tNew').value = ''; $('tNew').focus(); toast('');
    quick('addTask', { id: mine.id, title: title, stage: stage }, 0, title, function (d) {
      var t = { id: mine.id, title: title, at: 0, categoryId: '', stage: mine.stage, due: '', repeat: '', estimate: 0, steps: [] };
      if (stage === 'inbox') d.tasks.unshift(t); else d.tasks.push(t);
    }).catch(function () { if (!$('tNew').value) { adding = mine; $('tNew').value = title; } });   // 入れ直さなくてよいように、欄に戻す
  };

  // 直す
  var task = null;
  STAGE.forEach(function (s) { option($('kStage'), s[0], s[0] === 'inbox' ? 'とりあえず箱' : s[1]); });
  [['none', 'しない'], ['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月']].forEach(function (x) { option($('kRepeat'), x[0], x[1]); });
  [['', 'なし'], [5, '5分'], [15, '15分'], [30, '30分'], [60, '1時間'], [120, '2時間'], [240, '半日以上']].forEach(function (x) { option($('kEst'), x[0], x[1]); });
  function stepRow(s) {
    var row = el('k-step', '', $('kSteps')), i = document.createElement('input'), x = document.createElement('button');
    row.dataset.id = s.id || ''; if (s.done) row.classList.add('is-done');
    i.type = 'text'; i.maxLength = 200; i.value = s.text; i.autocomplete = 'off'; i.setAttribute('aria-label', s.done ? '終わった STEP' : 'STEP');
    i.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); stepRow({ text: '' }).focus(); } };   // 続けて入れられるように
    x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'この STEP を外す'); x.onclick = function () { row.remove(); };
    row.appendChild(i); row.appendChild(x);
    return i;
  }
  $('kAdd').onclick = function () { stepRow({ text: '' }).focus(); };
  function openTask(t) {
    task = t;
    $('kCat').textContent = ''; option($('kCat'), '', '未分類'); taskData.categories.forEach(function (c) { option($('kCat'), c.id, c.name); });
    $('kTitle').value = t.title; $('kStage').value = t.stage; $('kCat').value = t.categoryId; $('kDue').value = t.due; $('kRepeat').value = t.repeat || 'none'; $('kEst').value = t.estimate || '';
    if ($('kCat').selectedIndex < 0) $('kCat').value = '';
    $('kMarks').hidden = !taskData.marks; $('kPeople').checked = !!t.people; $('kSystem').checked = !!t.system;
    $('kSteps').textContent = ''; t.steps.forEach(stepRow); $('kError').textContent = '';
    $('kMore').open = (t.repeat || 'none') !== 'none' || !!(t.estimate || t.people || t.system || t.steps.length);
    $('tEditor').showModal(); $('tEditor').scrollTop = 0;
  }
  $('kCancel').onclick = function () { $('tEditor').close(); };
  $('kForm').onsubmit = function (e) {
    e.preventDefault();
    if ($('tEditor').dataset.busy) return;
    var now = { title: $('kTitle').value.trim(), stage: $('kStage').value, categoryId: $('kCat').value, due: $('kDue').value, repeat: $('kRepeat').value, estimate: $('kEst').value };
    var was = { title: task.title, stage: task.stage, categoryId: task.categoryId, due: task.due, repeat: task.repeat || 'none', estimate: String(task.estimate || '') };
    var steps = Array.prototype.map.call($('kSteps').children, function (r) { return { id: r.dataset.id, text: r.querySelector('input').value.trim() }; }).filter(function (s) { return s.text; });
    var body = { id: task.id, at: task.at };
    if (!now.title) { $('kError').textContent = '名前を入れてください'; $('kTitle').focus(); return; }
    Object.keys(now).forEach(function (k) { if (now[k] !== was[k]) body[k] = now[k]; });   // 変えた項目だけを送る
    if (taskData.marks) { if ($('kPeople').checked !== !!task.people) body.people = $('kPeople').checked; if ($('kSystem').checked !== !!task.system) body.system = $('kSystem').checked; }
    if (JSON.stringify(steps) !== JSON.stringify(task.steps.map(function (s) { return { id: s.id, text: s.text }; }))) body.steps = steps;
    if (Object.keys(body).length === 2) { $('tEditor').close(); return; }
    $('kSave').textContent = '保存中…'; $('kError').textContent = ''; working($('tEditor'), true);
    push('updateTask', body, task.at).then(function () {   // 直すときだけは、ほかの画面との食い違いを知らせるため、返事を待つ
      $('tEditor').close(); toast(body.stage ? '「' + $('kStage').selectedOptions[0].text + '」に移しました：' + now.title : '保存しました：' + now.title);
    }, function (err) { $('kError').textContent = '保存できたか確かめられませんでした：' + explain(err); })
      .then(function () { working($('tEditor'), false); $('kSave').textContent = '保存'; });
  };

  function placeButton(t, s) {
    var b = document.createElement('button'); b.className = 'main t-place'; b.textContent = '置く';
    b.setAttribute('aria-label', (s ? s.text : t.title) + 'を空き時間に置く');
    b.onclick = function () {
      var c = taskCategory(t);
      placing = { taskId: t.id, stepId: s ? s.id : '', title: (s ? s.text + '（' + t.title + '）' : t.title).slice(0, 200), len: Core.taskLength(t, s), category: c ? c.id : '' };
      toast('');
      $('placingText').textContent = '「' + placing.title + '」（' + Core.duration(placing.len) + '）を置く空きを押してください';
      $('placing').hidden = false; document.body.classList.add('is-placing');
      turn('plan');                          // 手帳にめくって、空きを選んでもらう
    };
    return b;
  }
  function stopPlacing() { placing = null; $('placing').hidden = true; document.body.classList.remove('is-placing'); }
  $('placingStop').onclick = stopPlacing;

  // 押した空きに、タスクの中身を入れた「予定を追加」を開く。room：その空きの残り（分）
  function placeAt(at, room, day) {
    var p = placing, len = Math.min(p.len, Math.max(15, room));
    edit(null, 'block', at, len, day);
    draft.task = p;
    $('eHead').textContent = 'タスクを置く'; $('eTitle').value = p.title; fillCategory(p.title); $('eCat').value = p.category;
    $('eLead').textContent = len < p.len ? 'この空きは ' + Core.duration(len) + ' なので、短くしました。目安は ' + Core.duration(p.len) + ' です。' : '時間を確かめて保存してください。タスクのほうは変わりません。';
    $('eAllBox').hidden = $('eRuleBox').hidden = true;
    $('eTitle').blur();
  }

  // ⚙：タスクの分類の色
  function fillTaskCats() {
    var on = document.body.classList.contains('has-tasks'); $('taskCats').hidden = !on; $('taskCatList').textContent = '';
    if (!on) return;
    if (!taskData) { el('note', '読み込み中…', $('taskCatList')); loadTasks().then(function () { if (!$('settings').hidden) fillTaskCats(); }, function (e) { $('taskCatList').textContent = 'タスクを読めませんでした：' + explain(e); }); return; }
    taskData.categories.forEach(function (c) {
      var label = document.createElement('label'), sel = document.createElement('select'), same = prefs.categories.filter(function (x) { return x.name === c.name; })[0];
      label.className = 't-cat'; label.appendChild(document.createTextNode(c.name)); sel.dataset.id = c.id;
      option(sel, '', same ? '同じ名前の「' + same.name + '」' : 'なし');
      prefs.categories.forEach(function (x) { option(sel, x.id, x.name); });
      sel.value = (prefs.taskCats || {})[c.id] || ''; label.appendChild(sel); $('taskCatList').appendChild(label);
    });
  }
  function readTaskCats() {
    var all = $('taskCatList').querySelectorAll('select'), out = {};
    if (!all.length) return prefs.taskCats || {};   // まだ読めていないときは、前の設定のまま
    all.forEach(function (s) { if (s.value) out[s.dataset.id] = s.value; });
    return out;
  }

  /* ---------- 秘書：文章 → 提案カード → いいよ → 書き込む ----------
   * AI の返事で、そのまま書き込むのは「はっきりした、重ならない予定の追加」だけ（GAS が auto を付けたもの）。ほかは「いいよ」を押すまで書かない。
   * 消す操作は出さない。対象の予定を開くだけで、消すのは本人が行う */
  var helper = null;
  function helperOn(h) {
    helper = h || null; $('toMonth').hidden = !(helper && helper.month) && !month;
    $('helperBar').hidden = !helper; $('tHelper').hidden = !helper; $('toNight').hidden = !(helper && helper.night);
    $('toSugo').hidden = $('nSugo').hidden = !(helper && helper.sugo);
    $('impOpen').hidden = !(helper && helper['import']);
    if (helper && helper.sugo) askMoon();
    if (helper && helper.night) adviseThink();
    if (helper && /[?&]open=thanks\b/.test(location.search) && !openedOnce) { openedOnce = true; openThanks(); }
  }
  var openedOnce = false;                    // アイコンの長押し（ショートカット）から開いたとき、1回だけ
  var pasting = false;                       // 相談の答えを貼るとき。提案はすべて「いいよ」を待つ
  function openHelper(paste) {
    paste = paste === true;
    if (paste !== pasting) { $('hText').value = ''; $('hList').textContent = ''; }
    pasting = paste; $('hHead').textContent = paste ? '相談の答えを手帳に入れる' : '予定・タスクを入れる';
    $('hPasteNote').hidden = !paste; $('hTalkNote').hidden = paste; $('hMic').hidden = paste || !Speech;
    $('hText').placeholder = paste ? 'ここに貼り付け' : '例：明日の10時から30分、打ち合わせ'; $('hText').setAttribute('aria-label', paste ? '相談の答え' : '話す内容');
    if (paste) $('hText').removeAttribute('maxlength'); else $('hText').maxLength = 1000;
    $('hPeopleNote').hidden = paste || !(helper.people || helper.biz);
    $('hMsg').textContent = helper.ai ? '' : 'AI には、まだつないでいません。つなぐと、ここで話した内容を整理できます。';
    $('hSend').disabled = !helper.ai; $('helper').showModal(); $('hText').focus();
  }
  $('tHelper').onclick = function () { openHelper(); };
  $('hClose').onclick = function () { $('helper').close(); };
  $('helper').addEventListener('close', function () { hush(); });
  $('hForm').onsubmit = function (e) {
    e.preventDefault();
    var text = $('hText').value.trim();
    if ($('helper').dataset.busy) return;
    if (!text) { $('hText').focus(); return; }
    var spoken = byVoice; hush(); byVoice = false;
    if (helper.night && TIRED.test(text)) { $('hList').textContent = ''; $('hText').value = ''; moodCard(); if (spoken) listenYes(); return; }   // 調子の言葉は、AI に送らない
    var rest = [];
    if (pasting) {
      var lines = Core.answerLines(text);
      if (lines && !lines.length) { $('hMsg').textContent = '「手帳に入れるもの」の下に、何も書かれていません'; return; }
      if (lines) { rest = lines.slice(5); text = lines.slice(0, 5).map(function (l) { return '・' + l; }).join('\n'); }   // 1回に読み取れるのは5つまで。残りは欄に残す
      if (text.length > 1000) { $('hMsg').textContent = '長すぎます。入れたいところだけを、1,000文字までで貼ってください'; return; }
    }
    working($('helper'), true); $('hMsg').textContent = ''; $('hList').textContent = ''; el('note', '整理しています…', $('hList'));
    ask('propose', { text: text }).then(function (r) {
      working($('helper'), false); $('hList').textContent = ''; $('hText').value = rest.length ? '手帳に入れるもの\n' + rest.join('\n') : '';
      if (rest.length) el('note', '5つずつ読み取ります。残りの' + rest.length + 'つは、上の欄に残してあります。下の提案に答えてから、もう一度「整理する」を押してください', $('hList'));
      if (pasting) r.items.forEach(function (x) { x.auto = false; });
      r.items.reduce(function (wait, x) { var c = card(x); return x.auto ? wait.then(c.go) : wait; }, Promise.resolve()).then(function () { if (spoken) listenYes(); });   // 自動の分は、順番に入れる
    }, function (err) { working($('helper'), false); $('hList').textContent = ''; $('hMsg').textContent = explain(err); });
  };

  /* ----- マイク（ブラウザの音声入力。声は Google に送られて文字になる） -----
   * 話した文章は欄に入れるだけで、勝手には送らない。読み取り違いや、話してはいけないことを、送る前に直せるように。
   * 声の「いいよ」は、待っている提案が1つで、その言葉だけを言ったときにだけ効く */
  var Speech = window.SpeechRecognition || window.webkitSpeechRecognition, mic = null, byVoice = false;
  var TIRED = /^(今日は|きょうは|今日|もう|ちょっと|すごく|とても|なんか|、|\s)*(疲れた|つかれた|疲れました|つかれました|しんどい)(よ|な|なあ|なぁ|ー|。|！|!|\s)*$/;
  var YES = /^(いいよ|良いよ|いいです|いいですよ|オッケー|オーケー|おっけー|ok|okay|はい|お願い|お願いします)$/, NO = /^(やめて|やめる|やめます|いいえ|だめ|ダメ|キャンセル)$/;
  $('hMic').hidden = !Speech;
  function micOff() { mic = null; $('hMic').textContent = '🎤 話す'; $('hMic').setAttribute('aria-pressed', 'false'); }
  function hush() { var m = mic; if (m) { micOff(); m.onresult = m.onend = m.onerror = null; try { m.abort(); } catch (e) { /* もう止まっている */ } } $('hHear').textContent = ''; }
  function hear(note, result, end) {
    hush();
    var m = new Speech(), failed = ''; mic = m; m.lang = 'ja-JP'; m.interimResults = true; m.continuous = false; m.maxAlternatives = 1;
    m.onresult = function (e) {
      var sure = '', maybe = '';
      for (var i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) sure += e.results[i][0].transcript; else maybe += e.results[i][0].transcript; }
      result(sure, maybe);
    };
    m.onerror = function (e) { failed = { 'not-allowed': 'マイクが許可されていません。ブラウザの設定で、マイクを許可してください', 'service-not-allowed': 'このブラウザでは、マイクの入力が使えません', 'audio-capture': 'マイクが見つかりません', network: '通信できず、声を文字にできませんでした', 'no-speech': '声が聞こえませんでした' }[e.error] || (e.error === 'aborted' ? '' : '声を文字にできませんでした'); };
    m.onend = function () { if (mic !== m) return; micOff(); $('hHear').textContent = failed; if (end) end(failed); };
    $('hMic').textContent = '■ 止める'; $('hMic').setAttribute('aria-pressed', 'true'); $('hHear').textContent = note;
    try { m.start(); } catch (e) { micOff(); $('hHear').textContent = 'マイクを始められませんでした'; }
  }
  $('hMic').onclick = function () {
    if (mic) { try { mic.stop(); } catch (e) { hush(); } return; }
    var before = $('hText').value.trim(); $('hMsg').textContent = '';
    hear('聞いています…', function (sure, maybe) { $('hText').value = ((before ? before + ' ' : '') + sure + maybe).slice(0, 1000); byVoice = true; },
      function (failed) { if (!failed && $('hText').value.trim()) { $('hHear').textContent = '文字を確かめて「整理する」を押してください'; $('hSend').focus(); } });
  };
  $('hText').addEventListener('input', function () { if (mic) hush(); });   // 手で直し始めたら、聞くのをやめる
  // 声で答える。待っている提案が1つのときだけ
  function listenYes() {
    var cards = Array.prototype.filter.call($('hList').querySelectorAll('.h-card'), function (c) { return c.querySelector('[data-yes]'); });
    if (!Speech || !$('helper').open || !cards.length) return;
    if (cards.length > 1) { $('hHear').textContent = '提案が' + cards.length + 'つあります。1つずつ、画面で選んでください'; return; }
    var box = cards[0], heard = '';
    hear('「いいよ」か「やめて」と話してください', function (sure) { heard = sure; }, function (failed) {
      if (failed || !box.isConnected) return;
      var w = heard.normalize('NFKC').toLowerCase().replace(/[\s、。!！.]/g, ''), yes = box.querySelector('[data-yes]');
      if (YES.test(w) && yes && !yes.disabled) { $('hHear').textContent = ''; yes.click(); }
      else if (NO.test(w)) { $('hHear').textContent = ''; box.remove(); }
      else $('hHear').textContent = '「' + heard + '」と聞こえました。画面のボタンで答えてください';
    });
  }
  function moodCard() {
    var day = nightDay(), box = el('h-card', '', $('hList')); el('h-title', '今日の調子：疲れた', box); el('note', Core.dateLabel(day) + '。この言葉は AI に送っていません。', box);
    var state = el('h-line', '', box), row = el('row', '', box);
    var yes = button('いいよ', 'main', function () {
      working(box, true); state.textContent = '書き込んでいます…';
      ask('saveNight', { date: day, mood: 'tired' }).then(function () { row.textContent = ''; state.textContent = '✓ 記録しました。' + (Core.now().minute > 870 || Core.now().minute < 240 ? '次の昼に、30分休むことを勧めます' : '昼に30分休むことを勧めます'); state.className = 'h-done'; adviseThink(true); },
        function (e) { working(box, false); state.textContent = '書き込めたか確かめられませんでした：' + explain(e); state.className = 'error'; });
    }, row); yes.dataset.yes = '1';
    button('やめる', 'text', function () { box.remove(); }, row);
  }

  function dayTime(d, t, len) { return (d ? Core.dateLabel(d) : '日付が未定') + '　' + (t ? t.replace(/^0/, '') + '–' + Core.hm((Core.parseHM(t) + len) % 1440) + '（' + Core.duration(len) + '）' : '時刻が未定'); }
  function button(text, cls, fn, box) { var b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.className = cls; b.onclick = fn; box.appendChild(b); return b; }

  // 1つの提案。go() で書き込む。do_ は書き込みの本体で、終わったら { text, undo } を返す
  function card(x) {
    var box = el('h-card', '', $('hList')), id = newId(), picked = 0, state = null, row, done = false;
    function line(t, cls) { return el(cls || 'h-line', t, box); }
    function refreshAll() { refresh(); if (taskData) updateTasks(); }
    function finish(r) {
      done = true; row.textContent = ''; state.textContent = '✓ ' + r.text; state.className = 'h-done';
      if (r.undo) button('元に戻す', 'text', function () {
        var b = this; b.disabled = true; state.textContent = '戻しています…';
        r.undo().then(function () { row.textContent = ''; state.textContent = '元に戻しました'; state.className = 'h-line'; refreshAll(); }, function (e) { b.disabled = false; state.textContent = '戻せませんでした：' + explain(e); });
      }, row);
      refreshAll();
    }
    function go() {
      if (done) return Promise.resolve();
      working(box, true); state.textContent = '書き込んでいます…'; state.className = 'h-line';
      return run().then(function (r) { working(box, false); finish(r); }, function (e) { working(box, false); state.textContent = '書き込めたか確かめられませんでした：' + explain(e); state.className = 'error'; });
    }
    function buttons(ok, fix) {
      state = line('', 'h-line'); row = el('row', '', box);
      if (ok) button(ok, 'main', go, row).dataset.yes = '1';
      if (fix) button('直してから', 'text', fix, row);
      button('やめる', 'text', function () { box.remove(); }, row);
    }
    // 候補が2つ以上あるときは、本人に選んでもらう
    function choose(list, label) {
      if (list.length < 2) return;
      var f = el('h-pick', '', box);
      list.forEach(function (t, i) {
        var l = document.createElement('label'), r = document.createElement('input'); r.type = 'radio'; r.name = 'pick' + id; r.checked = i === 0; r.onchange = function () { picked = i; };
        l.appendChild(r); l.appendChild(document.createTextNode(label(t))); f.appendChild(l);
      });
    }
    function evLabel(c) { return c.ev.title + '　' + (c.ev.allDay ? Core.dateLabel(c.ev.start) + ' 終日' : Core.dateLabel(Core.local(c.ev.start).date) + ' ' + Core.hm(Core.local(c.ev.start).minute)); }
    var run = function () { return Promise.resolve({ text: '' }); };

    if (x.type === 'event_add') {
      line('📅 ' + x.title, 'h-title'); line(x.allDay ? (x.date ? Core.dateLabel(x.date) : '日付が未定') + '　終日' : dayTime(x.date, x.time, x.minutes));
      var c0 = prefs.categories.filter(function (c) { return c.id === x.category; })[0];
      line((x.kind === 'fixed' ? '🔒 動かせない予定' : '動かせる予定') + (c0 ? '・' + c0.name : '') + (x.matrix ? '・' + MATRIX[x.matrix] : ''), 'note');
      x.notes.forEach(function (n) { line(n, 'note'); });
      if (x.clash && x.clash.length) line('⚠️ 重なっています：' + x.clash.join('、'), 'h-warn');
      var ready1 = x.date && (x.time || x.allDay);
      run = function () {
        var body = { by: 'ai', id: id, kind: x.kind, title: x.title, comment: x.comment, location: x.location, category: x.category, matrix: x.matrix, date: x.date };
        if (x.allDay) { body.allDay = true; body.endDate = x.date; } else { body.time = x.time; body.minutes = x.minutes; }
        return ask('createEvent', body).then(function (r) { return { text: '入れました', undo: function () { return ask('deleteEvent', { by: 'ai', kind: x.kind, id: id, etag: r.event.etag }); } }; });
      };
      buttons(ready1 ? 'いいよ' : '', function () {
        $('helper').close(); edit(null, x.kind, x.time ? Core.parseHM(x.time) : 9 * 60, x.minutes || 60, x.date || date);
        $('eTitle').value = x.title; fillCategory(x.title); $('eCat').value = x.category; $('eMatrix').value = x.matrix; $('eComment').value = x.comment; $('ePlace').value = x.location; $('eAll').checked = x.allDay; showNote(); openMore(); box.remove();
      });
      if (!ready1) state.textContent = '日付と時刻を「直してから」で選んでください';
    } else if (x.type === 'event_change') {
      line('📅 予定を変える：' + x.query, 'h-title');
      if (!x.found.length) { line('「' + x.query + '」の予定が見つかりませんでした（今日から60日、直せる予定だけ）'); buttons(''); return { go: go }; }
      if (x.found.length === 1) line(evLabel(x.found[0])); choose(x.found, evLabel);
      line('→ ' + [x.change.title ? '名前を「' + x.change.title + '」' : '', x.change.date ? Core.dateLabel(x.change.date) : '', x.change.time ? x.change.time.replace(/^0/, '') + 'から' : '', x.change.minutes ? Core.duration(x.change.minutes) : ''].filter(String).join('・') + ' に変える');
      run = function () {
        var f = x.found[picked], ev = f.ev, why = ev.biz ? '事業の予定は「次は、誰に届ける？」で直してください' : ev.locked ? ev.locked + 'なので、Google カレンダーで直してください' : ev.allDay ? '終日の予定は、予定を開いて直してください' : '';
        if (why) return Promise.reject(new Error(why));
        var at = Core.local(ev.start), was = { date: at.date, time: ('0' + Core.hm(at.minute)).slice(-5), minutes: (Date.parse(ev.end) - Date.parse(ev.start)) / 60000 };
        function body(w, title, etag) { var b = { by: 'ai', kind: f.kind, id: ev.id, etag: etag, date: w.date, time: w.time, minutes: w.minutes }; if (title) b.title = title; return b; }
        var to = { date: x.change.date || was.date, time: x.change.time || was.time, minutes: x.change.minutes || was.minutes };
        return ask('updateEvent', body(to, x.change.title, ev.etag)).then(function (r) { return { text: '変えました', undo: function () { return ask('updateEvent', body(was, x.change.title ? ev.title : '', r.event.etag)); } }; });
      };
      buttons('いいよ');
    } else if (x.type === 'task_add') {
      line('☑ ' + x.title, 'h-title');
      line([STAGE.filter(function (s) { return s[0] === x.stage; })[0][1], x.due ? shortDate(x.due) + 'まで' : '', x.estimate ? Core.duration(x.estimate) : '', x.repeat !== 'none' ? '🔁' : ''].filter(String).join('・') + ' のタスクにする');
      run = function () {
        return ask('addTask', { by: 'ai', id: id, title: x.title, stage: x.stage, due: x.due, repeat: x.repeat, estimate: x.estimate, categoryId: x.categoryId }).then(function () { return { text: 'タスクに入れました（直すときは、タスクの画面で）' }; });
      };
      buttons('いいよ');
    } else if (x.type === 'task_done') {
      line('☑ 完了にする：' + x.query, 'h-title');
      if (!x.found.length) { line('「' + x.query + '」のタスクが見つかりませんでした'); buttons(''); return { go: go }; }
      if (x.found.length === 1) line(x.found[0].title); choose(x.found, function (t) { return t.title; });
      run = function () { var t = x.found[picked]; return ask('completeTask', { by: 'ai', id: t.id }).then(function () { return { text: '完了にしました', undo: function () { return ask('uncompleteTask', { by: 'ai', id: t.id }); } }; }); };
      buttons('いいよ');
    } else if (x.type === 'thanks') {
      line('🤝 ' + x.what, 'h-title'); line((x.kind === 'words' ? 'もらった言葉' : '自分の記録') + (x.who ? '・' + x.who : '') + '・' + Core.dateLabel(x.date));
      run = function () { return ask('addThanks', { by: 'ai', id: id, date: x.date, kind: x.kind, who: x.who, what: x.what }).then(function () { return { text: '記録しました', undo: function () { return ask('removeThanks', { by: 'ai', id: id }); } }; }); };
      buttons('いいよ', function () { $('helper').close(); openThanks(x); box.remove(); });
    } else if (x.type === 'open') {
      line('🔎 ' + x.query, 'h-title'); if (x.note) line(x.note, 'note');
      if (!x.found.length && !x.tasks.length) line('見つかりませんでした'); else line('開いて確かめてください。消すときは、開いた画面でご自身で行います。', 'note');
      x.found.forEach(function (c) { button('📅 ' + evLabel(c), 'text h-open', function () { $('helper').close(); detail(c.ev, c.kind, c.ev.allDay ? allDayText(c.ev) : Core.dateLabel(Core.local(c.ev.start).date) + '　' + when(c.ev)); }, box); });
      x.tasks.forEach(function (t) { button('☑ ' + t.title, 'text h-open', function () { $('helper').close(); stage = t.stage; turn('tasks'); updateTasks(); }, box); });
      buttons('');
    } else if (x.type === 'visit' || x.type === 'person_add' || x.type === 'apo' || x.type === 'meeting') {
      peopleCard(x, { id: id, line: line, buttons: buttons, choose: choose, box: box, picked: function () { return picked; }, setRun: function (f) { run = f; }, state: function () { return state; } });
    } else { line(x.note || '読み取れませんでした'); buttons(''); }
    return { go: go };
  }

  /* ---------- 秘書：縁つむぎ・次は誰に（段階H）。人を決めるのは本人。AI が決めた人のまま書かない ---------- */
  function personLabel(p) { return p ? p.name + (p.kana ? '（' + p.kana + '）' : '') : '縁つむぎの人とはつなげない'; }
  function undoOf(id) { return function () { return ask('undoWrite', { by: 'ai', id: id }); }; }
  function peopleCard(x, c) {
    var line = c.line, id = c.id;
    if (x.type === 'visit') {
      line('👤 面会記録：' + x.who + 'さん', 'h-title'); line(Core.dateLabel(x.date) + (x.place ? '・' + x.place : '')); if (x.content) line(x.content, 'note');
      if (!x.people.length) {
        line('縁つむぎに「' + x.who + '」さんが見つかりません。新しい人として登録してから、記録します。', 'h-warn');
        c.setRun(function () {
          return ask('addPerson', { by: 'ai', id: newId(), name: x.who }).then(function (r) {
            return ask('addVisit', { by: 'ai', id: id, personId: r.person.id, date: x.date, place: x.place, content: x.content });
          }).then(function () { return { text: '登録して、記録しました（直すときは、縁つむぎで）' }; });
        });
        c.buttons('登録して記録');
        return;
      }
      if (x.people.length === 1) line(personLabel(x.people[0])); else line('どの人ですか？', 'note');
      c.choose(x.people, personLabel);
      c.setRun(function () {
        return ask('addVisit', { by: 'ai', id: id, personId: x.people[c.picked()].id, date: x.date, place: x.place, content: x.content })
          .then(function () { return { text: '面会記録に入れました（直すときは、縁つむぎで）', undo: undoOf(id) }; });
      });
      c.buttons('いいよ');
    } else if (x.type === 'person_add') {
      line('👤 新しい人：' + x.name + (x.kana ? '（' + x.kana + '）' : ''), 'h-title'); x.notes.forEach(function (n) { line(n, 'note'); });
      if (x.same.length) line('⚠️ 似た名前の人がいます：' + x.same.map(personLabel).join('、') + '。同じ人なら「やめる」を押してください。', 'h-warn');
      c.setRun(function () {
        return ask('addPerson', { by: 'ai', id: id, name: x.name, kana: x.kana, sameOk: x.same.length > 0 }).then(function () { return { text: '縁つむぎに登録しました（電話などは、縁つむぎで書いてください）', undo: undoOf(id) }; });
      });
      c.buttons(x.same.length ? '別の人として登録' : 'いいよ');
    } else if (x.type === 'apo') {
      line('🤝 アポ：' + x.who + 'さん', 'h-title');
      line((x.match ? '予定のアポ（' + Core.dateLabel(x.date) + (x.match.time ? ' ' + x.match.time.replace(/^0/, '') : '') + '）を「実施」にします' : x.status + '・' + (x.date ? Core.dateLabel(x.date) : '日付が未定') + (x.time ? ' ' + x.time.replace(/^0/, '') : '')));
      if (x.good.length) line('札：' + x.good.join('、'), 'note');
      if (x.reaction) line('反応：' + x.reaction, 'note');
      if (x.next) line('次の一手：' + x.next, 'note');
      var list = x.people.length ? x.people.concat([null]) : [], plan = !x.match && x.status === '予定' && x.date && x.time, also = null;
      if (!x.match && list.length) { if (x.people.length === 1) line('縁つむぎ：' + personLabel(x.people[0]), 'note'); c.choose(list, personLabel); }
      if (plan) {
        var l = document.createElement('label'); also = document.createElement('input'); also.type = 'checkbox'; also.checked = true;
        l.className = 'h-also'; l.appendChild(also); l.appendChild(document.createTextNode('手帳にも「アポ（' + x.who + 'さん）」を入れる')); c.box.appendChild(l);
      }
      c.setRun(function () {
        var p = list.length ? list[c.picked()] : null, body = x.match ? { by: 'ai', id: id, match: x.match.id, good: x.good, reaction: x.reaction, next: x.next }
          : { by: 'ai', id: id, date: x.date, time: x.time, status: x.status, who: x.who + 'さん', personId: p ? p.id : '', good: x.good, reaction: x.reaction, next: x.next };
        return ask('saveApo', body).then(function () {
          if (!also || !also.checked) return { text: (x.match ? 'アポを「実施」にしました' : 'アポ帳に入れました') + '（直すときは、次は誰にで）', undo: undoOf(id) };
          var eid = newId();
          return ask('createEvent', { by: 'ai', id: eid, kind: 'fixed', title: 'アポ（' + x.who + 'さん）', date: x.date, time: x.time, minutes: x.minutes, comment: '', location: '', category: '', matrix: '' }).then(function (r) {
            return { text: 'アポ帳と手帳に入れました', undo: function () { return ask('deleteEvent', { by: 'ai', kind: 'fixed', id: eid, etag: r.event.etag }).then(undoOf(id)); } };
          }, function (e) { return { text: 'アポ帳に入れました。手帳には入れられませんでした：' + explain(e), undo: undoOf(id) }; });
        });
      });
      c.buttons(x.date ? 'いいよ' : '');
      if (!x.date) c.state().textContent = '日付がわからないので、次は誰にで入れてください';
    } else if (x.type === 'meeting') {
      line('💼 ' + x.title, 'h-title'); line(dayTime(x.date, x.time, x.minutes));
      line(['事業の予定', x.kind, x.format, x.place].filter(String).join('・'), 'note'); if (x.content) line(x.content, 'note'); x.notes.forEach(function (n) { line(n, 'note'); });
      c.setRun(function () {
        return ask('addMeeting', { by: 'ai', id: id, title: x.title, kind: x.kind, date: x.date, time: x.time, minutes: x.minutes, format: x.format, place: x.place, content: x.content })
          .then(function (r) { return { text: '事業の予定に入れました' + (r.note ? '。' + r.note : '（カレンダーにも入りました）'), undo: undoOf(id) }; });
      });
      c.buttons(x.date && x.time ? 'いいよ' : '');
      if (!(x.date && x.time)) c.state().textContent = '日付と時刻がわからないので、次は誰にで入れてください';
    }
  }

  /* ---------- 役立ち記録（事実の一覧だけ。件数や点数は出さない） ---------- */
  var span = 'week', base = Core.now().date, thanksItems = [], thanksTurn = 0, writingThanks = null, askWords = '';
  function openThanks(x) {
    base = Core.now().date; writingThanks = null;
    $('wWhat').value = x && x.what ? x.what : ''; $('wWho').value = x && x.who ? x.who : ''; $('wDate').value = x && x.date ? x.date : base; $('wDate').max = base;
    $('wForm').elements.wkind.value = x && x.kind ? x.kind : 'self'; $('wError').textContent = $('wNote').textContent = '';
    $('thanks').showModal(); $('thanks').scrollTop = 0; if (!x || !x.what) $('wWhat').focus(); showThanks();
  }
  $('toThanks').onclick = function () { openThanks(); };
  $('wClose').onclick = function () { $('thanks').close(); };
  $('thanks').addEventListener('close', function () { askWords = ''; });
  function range() {
    if (span === 'week') { var a = Core.weekStart(base); return { from: a, to: Core.addDays(a, 6), label: shortDate(a) + '〜' + shortDate(Core.addDays(a, 6)) }; }
    return { from: base.slice(0, 8) + '01', to: monthEnd(base), label: base.slice(0, 4) + '年' + Number(base.slice(5, 7)) + '月' };
  }
  function showThanks() {
    var r = range(), mine = ++thanksTurn;
    $('wWeek').setAttribute('aria-pressed', String(span === 'week')); $('wMonth').setAttribute('aria-pressed', String(span === 'month'));
    $('wLabel').textContent = r.label; $('wNext').disabled = r.to >= Core.now().date; $('wMsg').textContent = ''; $('wList').textContent = ''; el('note', '読み込み中…', $('wList'));
    ask('listThanks', { from: r.from, to: r.to }).then(function (x) { if (mine === thanksTurn) { thanksItems = x.items; drawThanks(); } })
      .catch(function (e) { if (mine === thanksTurn) { $('wList').textContent = ''; $('wMsg').textContent = '読めませんでした：' + explain(e); } });
  }
  function drawThanks() {
    var f = $('wFilter').value, list = thanksItems.filter(function (x) { return !f || x.kind === f; }), last = '';
    $('wList').textContent = ''; if (!list.length) el('note', 'この期間の記録はありません。', $('wList'));
    list.forEach(function (x) {
      if (x.date !== last) { el('fhead', Core.dateLabel(x.date), $('wList')); last = x.date; }
      var row = el('w-item', '', $('wList')), t = el('t-text', '', row); el('', x.what, t); el('note', (x.kind === 'words' ? 'もらった言葉' : '自分の記録') + (x.who ? '・' + x.who : '') + (x.task ? '・' + x.task : ''), t);
      var b = button('消す', 'text', function () {
        if (b.textContent === '消す') { b.textContent = '本当に消す'; b.classList.add('danger'); return; }
        b.disabled = true; ask('removeThanks', { id: x.id }).then(showThanks, function (e) { b.disabled = false; $('wMsg').textContent = '消せませんでした：' + explain(e); });
      }, row);
      b.setAttribute('aria-label', x.what + 'を消す');
    });
  }
  $('wFilter').onchange = drawThanks;
  $('wWeek').onclick = function () { span = 'week'; showThanks(); }; $('wMonth').onclick = function () { span = 'month'; showThanks(); };
  function move(n) { base = span === 'week' ? Core.addDays(base, n * 7) : n < 0 ? Core.addDays(base.slice(0, 8) + '01', -1) : Core.addDays(monthEnd(base), 1); if (base > Core.now().date) base = Core.now().date; showThanks(); }
  $('wPrev').onclick = function () { move(-1); }; $('wNext').onclick = function () { move(1); };
  $('wForm').onsubmit = function (e) {
    e.preventDefault();
    if ($('thanks').dataset.busy) return;
    var b = { date: $('wDate').value || Core.now().date, kind: $('wForm').elements.wkind.value, who: $('wWho').value.trim(), what: $('wWhat').value.trim(), task: askWords }, key = JSON.stringify(b);
    if (!b.what) { $('wError').textContent = '何が助かったかを入れてください'; $('wWhat').focus(); return; }
    if (!writingThanks || writingThanks.key !== key) writingThanks = { key: key, id: newId() };   // 通信が切れてやり直しても、2つできないように
    b.id = writingThanks.id; $('wError').textContent = ''; working($('thanks'), true);
    ask('addThanks', b).then(function () { writingThanks = null; askWords = $('wNote').textContent = ''; $('wWhat').value = $('wWho').value = ''; base = b.date; showThanks(); }, function (err) { $('wError').textContent = '記録できたか確かめられませんでした：' + explain(err); })
      .then(function () { working($('thanks'), false); $('wNext').disabled = range().to >= Core.now().date; });
  };

  /* ---------- 秘書に相談：入口は1つ。中で「相談・入れる・振り返る」に分ける 2026-12-30 ---------- */
  $('toDesk').onclick = function () {
    var n = Core.now().minute, late = helper.night && (n >= 17 * 60 || n < 240);   // 夕方からは、振り返りをいちばん上に
    $('kList').insertBefore(late ? $('toNight') : $('toConsult'), $('kList').firstChild);
    if (!late) $('kList').appendChild($('toNight'));
    $('desk').showModal();
  };
  $('kClose').onclick = function () { $('desk').close(); };
  $('toHelper').onclick = function () { $('desk').close(); openHelper(); };
  $('toAnswer').onclick = function () { $('desk').close(); openHelper(true); };

  // 今日の流れを相談する。予定は読むだけ。文章はコピーして本人が貼る（URL には何も入れない）
  var consultTurn = 0;
  $('toConsult').onclick = function () {
    var now = Core.now(), mine = ++consultTurn, next = Core.addDays(now.date, 1);
    $('desk').close(); $('cBody').hidden = true; $('cStop').hidden = false; $('cText').value = $('cDone').textContent = ''; $('cOpen').hidden = true;
    $('cMsg').textContent = '予定を読んでいます…'; $('consult').showModal();
    Promise.all([ask('getDay', { date: now.date }), ask('getDay', { date: next })]).then(function (r) {
      if (mine !== consultTurn) return;
      var days = [Core.consultDay(r[0], now.date, r[0].settings, now), Core.consultDay(r[1], next, r[1].settings, now)];
      $('cMsg').textContent = ''; $('cStop').hidden = true; $('cBody').hidden = false; $('cText').value = Core.consultText(days, now);
      $('cList').textContent = '';
      days.forEach(function (d, i) {
        el('c-day', (i ? '明日 ' : '今日 ') + Core.dateLabel(d.date), $('cList'));
        if (!d.items.length) el('note', '予定はありません', $('cList'));
        d.items.forEach(consultRow);
      });
      $('consult').scrollTop = 0;
    }).catch(function (e) { if (mine === consultTurn) $('cMsg').textContent = '予定を読めませんでした：' + explain(e); });
  };
  function consultRow(x) {
    var row = el('c-row', '', $('cList')), name = el('c-name', '', row);
    function draw() { name.textContent = x.time + ' ' + (x.hide ? '予定あり' : x.title) + (x.fixed ? ' 🔒' : ''); row.classList.toggle('is-hidden', !!x.hide); b.textContent = x.hide ? '戻す' : '名前を消す'; b.setAttribute('aria-label', x.time + ' ' + x.title + '：' + b.textContent); }
    var b = button('', 'text', function () {
      // 本人が直した文章を消さないように、その予定の行だけを書きかえる
      var lines = $('cText').value.split('\n'), at = lines.indexOf(Core.consultLine(x, x.hide));
      if (at < 0) { $('cMsg').textContent = '文章を直してあるので、この予定は下の「渡す文章」の中で直してください'; $('cText').focus(); return; }
      $('cMsg').textContent = ''; x.hide = !x.hide; lines[at] = Core.consultLine(x, x.hide); $('cText').value = lines.join('\n'); changed(); draw();
    }, row);
    draw();
  }
  function changed() { $('cDone').textContent = ''; $('cOpen').hidden = true; }   // 直したあとは、もう一度コピーしてもらう
  $('cText').addEventListener('input', changed);
  $('cCopy').onclick = function () {
    function done() { $('cMsg').textContent = ''; $('cDone').textContent = 'コピーしました。Claude の画面で長押し（パソコンは Ctrl＋V）して貼り付け、送ってください。'; $('cOpen').hidden = false; $('cOpen').click(); }
    function byHand() {
      $('cText').focus(); $('cText').select();
      if (document.execCommand('copy')) done(); else { $('cMsg').textContent = 'コピーできませんでした。文章を長押しして選び、コピーしてから「Claude を開く」を押してください'; $('cOpen').hidden = false; }
    }
    if (navigator.clipboard) navigator.clipboard.writeText($('cText').value).then(done, byHand); else byHand();
  };
  $('cClose').onclick = $('cStop').onclick = function () { $('consult').close(); };
  $('consult').addEventListener('close', function () { consultTurn++; $('cText').value = $('cList').textContent = ''; });

  /* ---------- 目標すごろくへの入口と、満月・新月 2026-12-31 ---------- */
  function openSugo(moon) { location.href = 'sugoroku.html' + (moon ? '?moon=1' : ''); }
  $('toSugo').onclick = function () { openSugo(false); };
  $('nSugo').onclick = function () { openSugo(false); };
  // 満月と新月の日に、はじめて開いたとき1回だけ聞く。その日は、考える時間の声かけを休む
  function askMoon() {
    var today = Core.now().date, m = today >= Core.SUGO_START ? Core.moonOn(today) : '';
    $('toSugo').textContent = (m ? moonMark(today) : '🎲') + ' すごろく';
    if (!m || load('techou.moonDay') === today || document.querySelector('dialog[open]')) return;
    keep('techou.moonDay', today);
    $('mqHead').textContent = moonMark(today) + ' 今日は' + (m === 'full' ? '満月' : '新月') + 'です';
    $('mqText').textContent = m === 'full' ? '何か手放すものはありますか？' : '何か新しく始めるものはありますか？';
    $('moonAsk').showModal();
  }
  function moonMark(d) { var m = Core.moonOn(d); return m === 'full' ? '🌕' : m === 'new' ? '🌑' : ''; }
  $('mqGo').onclick = function () { $('moonAsk').close(); openSugo(true); };
  $('mqNo').onclick = function () { $('moonAsk').close(); };
  // 旅行・休みの予定を入れたら、すごろくのお休みもすすめる
  var restFor = null;
  function askRest(name, from, to) {
    if (!helper || !helper.sugo || to < Core.now().date || to < Core.SUGO_START) return;
    restFor = { id: 'r' + newId().slice(0, 20), from: from, to: to, name: name.slice(0, 20) };
    $('rqText').textContent = shortDate(from) + (to === from ? '' : '〜' + shortDate(to)) + 'は、すごろくもお休みにしますか？ お休みの間は、マスが灰色になりません。';
    $('rqMsg').textContent = ''; $('restAsk').showModal();
  }
  $('rqYes').onclick = function () {
    working($('restAsk'), true); $('rqMsg').textContent = '';
    ask('addSugoRest', restFor).then(function () { $('restAsk').close(); toast('すごろくもお休みにしました'); }, function (e) { $('rqMsg').textContent = '保存できませんでした：' + explain(e); })
      .then(function () { working($('restAsk'), false); });
  };
  $('rqNo').onclick = function () { $('restAsk').close(); };

  /* ---------- 夜の振り返り（点数・件数・連続記録は出さない。AI には送らない） ---------- */
  var MOOD = [['good', '元気'], ['normal', 'ふつう'], ['tired', '疲れた']], THOUGHT = [['yes', 'はい'], ['no', 'いいえ']], night = null, nightTurn = 0, picked = null;
  function nightDay() { var n = Core.now(); return n.minute < 240 ? Core.addDays(n.date, -1) : n.date; }   // 朝4時までは、前の日の分
  function choices(box, name, list) {
    list.forEach(function (x) {
      var l = document.createElement('label'), r = document.createElement('input'); r.type = 'radio'; r.name = name; r.value = x[0];
      r.onchange = function () { saveNight(name === 'mood' ? { mood: x[0] } : { thought: x[0] }); };
      l.appendChild(r); l.appendChild(document.createTextNode(' ' + x[1])); box.appendChild(l);
    });
  }
  choices($('nMood'), 'mood', MOOD); choices($('nThought'), 'thought', THOUGHT);
  function mark(box, value) { box.querySelectorAll('input').forEach(function (r) { r.checked = r.value === value; }); }
  $('toNight').onclick = function () {
    $('desk').close();
    var day = nightDay(); night = null; $('nDay').textContent = Core.dateLabel(day) + '。1分で終わります。押すとすぐに残ります。';
    $('nMsg').textContent = $('nSaved').textContent = $('nList').textContent = ''; $('nBody').hidden = true; $('nForm').hidden = true; $('nPast').hidden = false;
    $('night').showModal(); $('night').scrollTop = 0; loadNight(day);
  };
  $('nClose').onclick = function () { $('night').close(); };
  function loadNight(day) {
    var mine = ++nightTurn; if (!night) $('nMsg').textContent = '読み込み中…';
    return ask('getNight', { date: day }).then(function (r) {
      if (mine !== nightTurn) return;
      var first = !night; night = r; $('nMsg').textContent = ''; $('nBody').hidden = false;
      if (first) { mark($('nMood'), r.mood); mark($('nThought'), r.thought); }
      drawNight();
    }).catch(function (e) { if (mine === nightTurn) $('nMsg').textContent = '読めませんでした：' + explain(e); });
  }
  function drawNight() {
    $('nThings').textContent = $('nThanks').textContent = '';
    if (!night.things.length) el('note', '今日の予定と、終わったタスクはありません。', $('nThings'));
    night.things.forEach(function (x) { button((x.kind === 'task' ? '☑ ' : '📅 ') + x.title, 'text h-open', function () { pick(x.title); }, $('nThings')); });
    button('＋ ほかのこと', 'text', function () { pick(''); }, $('nThings'));
    if (!night.thanks.length) el('note', 'まだありません。', $('nThanks'));
    night.thanks.forEach(function (x) { var t = el('w-item', '', $('nThanks')), b = el('t-text', '', t); el('', x.what, b); el('note', (x.kind === 'words' ? 'もらった言葉' : '自分の記録') + (x.who ? '・' + x.who : '') + (x.task ? '・' + x.task : ''), b); });
  }
  function pick(title) {
    picked = { title: title, id: newId() }; $('nPicked').textContent = title || 'ほかのこと'; $('nWhat').value = $('nWho').value = $('nError').textContent = '';
    $('nThings').hidden = true; $('nForm').hidden = false; $('nWhat').focus();
  }
  function unpick() { picked = null; $('nForm').hidden = true; $('nThings').hidden = false; }
  $('nCancel').onclick = unpick;
  $('nForm').onsubmit = function (e) {
    e.preventDefault();
    if ($('night').dataset.busy) return;
    var what = $('nWhat').value.trim(); if (!what) { $('nError').textContent = '何が助かったかを入れてください'; $('nWhat').focus(); return; }
    var item = { date: night.date, kind: 'self', who: $('nWho').value.trim(), what: what, task: picked.title };
    working($('night'), true); $('nError').textContent = '';
    ask('addThanks', Object.assign({ id: picked.id, how: 'night' }, item)).then(function () { night.thanks.unshift(item); unpick(); drawNight(); }, function (err) { $('nError').textContent = '記録できたか確かめられませんでした：' + explain(err); })
      .then(function () { working($('night'), false); });
  };
  // 押した順に1つずつ送る。失敗したら知らせて、選び直してもらう
  var nightChain = Promise.resolve();
  function saveNight(body) {
    body.date = night.date; $('nSaved').textContent = '保存中…'; $('nMsg').textContent = '';
    nightChain = nightChain.then(function () { return ask('saveNight', body); }).then(function (r) { $('nSaved').textContent = '保存しました'; if (night) { night.mood = r.mood; night.thought = r.thought; } },
      function (e) { $('nSaved').textContent = ''; $('nMsg').textContent = '保存できませんでした。もう一度選んでください：' + explain(e); if (night) { mark($('nMood'), night.mood); mark($('nThought'), night.thought); } });
  }
  function nameOf(list, v) { var x = list.filter(function (y) { return y[0] === v; })[0]; return x ? x[1] : '—'; }
  $('nPast').onclick = function () {
    var to = nightDay(); $('nPast').hidden = true; $('nList').textContent = ''; el('note', '読み込み中…', $('nList'));
    ask('listNights', { from: Core.addDays(to, -30), to: to }).then(function (r) {
      $('nList').textContent = ''; el('fhead', 'これまでの30日', $('nList'));
      if (!r.items.length) el('note', 'まだ記録がありません。', $('nList'));
      r.items.forEach(function (x) { el('n-past', Core.dateLabel(x.date) + '　' + nameOf(MOOD, x.mood) + '・考える時間：' + ({ yes: '取れた', no: '取れなかった' }[x.thought] || '—'), $('nList')); });
    }).catch(function (e) { $('nList').textContent = ''; $('nPast').hidden = false; $('nMsg').textContent = '読めませんでした：' + explain(e); });
  };

  /* ---------- 昼に休む時間（考える時間・お昼寝）：疲れた日と、人と会う予定が続いた日だけ勧める。押すまで入れない 2026-12-31 ----------
   * 置くのは11時から15時の間で、12時にいちばん近い空き */
  var THINK_KEY = 'techou.think', thinkSlot = null, advising = false, NAP = 'お昼寝';
  function quietIcon(ev) { return ev.think !== 'on' ? '' : ev.title === NAP ? '😴' : '🌿'; }
  function thinkEnd() { $('thinkBar').hidden = true; keep(THINK_KEY, Core.now().date); }
  // again：今日もう出していても、出し直す（「疲れた」と入れたとき）
  function adviseThink(again) {
    var day = Core.now().date, minute = Core.now().minute;
    if (helper && helper.sugo && day >= Core.SUGO_START && Core.moonOn(day)) return;   // 満月と新月の日は、月の問いかけだけにする
    if (advising || (!again && (load(THINK_KEY) === day || !$('thinkBar').hidden))) return;
    if (!prefs || minute > 870 || minute < 240) return;   // 14時半をすぎたら、今日の分は勧めない
    advising = true;
    Promise.all([ask('thinkAdvice', { date: day }), ask('getDay', { date: day })]).then(function (r) {
      if (r[0].has) { thinkEnd(); return; }
      var why = { tired: '疲れているようなので、昼に少し休みませんか？', people: '人と会う予定が続いたので、昼に少し休みませんか？' }[r[0].why];
      if (!why) return;                      // ふだんの日は、声をかけない
      thinkSlot = Core.quietSlot(Core.dayModel(r[1], day, r[1].settings), Core.now().minute, r[0].minutes);
      if (thinkSlot) { thinkSlot.date = day; thinkSlot.minutes = r[0].minutes; }
      $('thinkText').textContent = why + '\n' + (thinkSlot ? Core.hm(thinkSlot.start) + 'から' + r[0].minutes + '分' + (thinkSlot.inside ? '（「' + thinkSlot.inside + '」の間）' : '') + '。あとで動かせます。' : '11時から15時に、' + r[0].minutes + '分の空きがありません。動かせる予定をずらすと取れます。');
      $('thinkOk').hidden = $('napOk').hidden = !thinkSlot; $('thinkNo').textContent = thinkSlot ? '今日はしない' : '閉じる'; $('thinkBar').hidden = false;
    }).catch(function () { /* 読めないときは、次に開いたときに */ }).then(function () { advising = false; });
  }
  $('thinkNo').onclick = thinkEnd;
  function putQuiet(title, pick) {           // pick：うすい枠から選んだとき
    var s = thinkSlot, body = { kind: 'block', id: newId(), title: title, comment: '', date: s.date, time: ('0' + Core.hm(s.start)).slice(-5), minutes: s.minutes, think: 'on', buffer: 'off' };
    var box = pick || $('thinkBar'); working(box, true);
    ask('createEvent', body).then(function (r) {
      if (pick) pick.close(); if (!pick || s.date === Core.now().date) thinkEnd(); go(s.date);
      toast('入れました：' + title + '（' + Core.hm(s.start) + 'から）', function () { return ask('deleteEvent', { kind: 'block', id: body.id, etag: r.event.etag }).then(refresh); });
    }, function (e) { $(pick ? 'pMsg' : 'thinkText').textContent = '入れられたか確かめられませんでした：' + explain(e); }).then(function () { working(box, false); });
  }
  $('thinkOk').onclick = function () { putQuiet('考える時間'); };
  $('napOk').onclick = function () { putQuiet(NAP); };

  // 毎日の昼休みの、うすい枠（1日の画面だけ）。見せるだけで、押して選ぶまで何も書き込まない
  function restSlot(m) {
    var now = Core.now();
    if (!helper || !helper.night || m.date < now.date || m.main.some(function (x) { return x.ev.think === 'on'; })) return null;
    var s = Core.quietSlot(m, m.date === now.date ? now.minute : 0, 30);
    return s && { start: s.start, inside: s.inside, minutes: 30, date: m.date };
  }
  function pickRest(s) {
    thinkSlot = s;
    $('pText').textContent = Core.dateLabel(s.date) + '　' + Core.hm(s.start) + 'から' + s.minutes + '分' + (s.inside ? '（「' + s.inside + '」の間）' : '') + '。あとで動かせます。';
    $('pMsg').textContent = ''; $('restPick').showModal();
  }
  $('pNap').onclick = function () { putQuiet(NAP, $('restPick')); };
  $('pThink').onclick = function () { putQuiet('考える時間', $('restPick')); };
  $('pNo').onclick = function () { $('restPick').close(); };
  // 昼に休めたら、すごろくの「昼に整えた」にも印を付ける
  $('dRest').onclick = function () {
    var d = Core.local(open.ev.start).date;
    working($('detail'), true); $('dError').textContent = '';
    ask('setSugoDay', { date: d, key: 'hi', on: true }).then(function (r) {
      $('detail').close();
      if (r.was) toast('すごろくには、もう記録してあります'); else toast('すごろくの「昼に整えた」に記録しました', function () { return ask('setSugoDay', { date: d, key: 'hi', on: false }); });
    }, function (e) { $('dError').textContent = '記録できませんでした：' + explain(e); }).then(function () { working($('detail'), false); });
  };

  /* ---------- 探す ---------- */
  $('find').onclick = function () {
    if (!ready()) { openSettings(true); return; }
    $('fMsg').textContent = ''; $('finder').showModal(); $('fWord').select();
  };
  $('fClose').onclick = function () { $('finder').close(); };
  $('fForm').onsubmit = function (e) {
    e.preventDefault();
    var q = $('fWord').value.trim();
    if ($('finder').dataset.busy) return;
    $('fList').textContent = '';
    if (!q) { $('fMsg').textContent = '探す言葉を入れてください'; return; }
    working($('finder'), true); $('fMsg').textContent = ''; el('note', '探しています…', $('fList'));
    ask('searchEvents', { q: q }).then(function (r) {
      $('fList').textContent = '';
      found('これからの予定', r.coming); found('これまでの予定', r.past);
      if (!r.coming.length && !r.past.length) el('note', '「' + q + '」は見つかりませんでした。', $('fList'));
      if (r.more) el('note', '多いので、近いものから50件ずつ出しています。言葉を足すと絞れます。', $('fList'));
    }).catch(function (err) { $('fList').textContent = ''; $('fMsg').textContent = '探せませんでした：' + explain(err); })
      .then(function () { working($('finder'), false); });
  };
  function found(head, list) {
    if (!list.length) return;
    el('fhead', head + '（' + list.length + '件）', $('fList'));
    list.forEach(function (x) {
      var at = x.allDay ? { date: x.start } : Core.local(x.start), year = at.date.slice(0, 4);
      var b = el('hit', '', $('fList'));
      el('hwhen', (year === Core.now().date.slice(0, 4) ? '' : year + '年') + Core.dateLabel(at.date) + ' ' + (x.allDay ? '終日' : Core.hm(at.minute)), b);
      el('hname', (x.kind === 'fixed' ? '🔒' : '') + (x.repeat ? '🔁' : '') + x.title, b);
      press(b, function () { $('finder').close(); setView('day', at.date); });
    });
  }

  /* ---------- ファイルから予定を取り込む 2027-01-02 ----------
   * ファイルは端末の中で読む。選んだ予定だけを GAS に送る（AI には送らない） */
  var impRows = [], impLast = null, impRun = null;
  function hex(n) { var a = new Uint8Array(n / 2); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  $('impOpen').onclick = function () {
    openSettings(false); impRows = []; impRun = null; $('iFile').value = ''; $('iList').textContent = $('iMsg').textContent = $('iSum').textContent = ''; $('iPick').hidden = $('iUndoBox').hidden = true; $('iGo').hidden = true;
    $('importer').showModal(); impCheck([]);
  };
  $('iClose').onclick = function () { $('importer').close(); };
  function impSpan() { var d = Core.now().date; return { from: d, to: Core.addDays(d, 365) }; }
  function impUndoShow(last) {
    impLast = last; $('iUndoBox').hidden = !last; $('iUndoAsk').hidden = true; $('iUndo').hidden = false;
    if (last) $('iUndoText').textContent = '前回の取り込み：' + last.at.slice(0, 16) + '　' + last.count + '件';
  }
  function impCheck(items) { return ask('importCheck', impSpan()).then(function (r) { impUndoShow(r.last); return Core.importRows(items, r.have); }, function (e) { $('iMsg').textContent = '手帳の予定を読めませんでした：' + explain(e); throw e; }); }
  $('iFile').onchange = function () {
    var files = Array.prototype.slice.call(this.files), s = impSpan(); if (!files.length) return;
    impRun = null; $('iMsg').textContent = ''; $('iList').textContent = ''; $('iSum').textContent = '読んでいます…'; $('iPick').hidden = $('iGo').hidden = true;
    if (files.some(function (f) { return f.size > 20000000; })) { $('iSum').textContent = ''; $('iMsg').textContent = 'ファイルが大きすぎます'; return; }
    Promise.all(files.map(function (f) { return f.text(); })).then(function (t) {
      var all = { items: [], past: 0, later: 0, bad: 0, once: 0 };
      t.forEach(function (x) { var p = Core.parseIcs(x, s.from, s.to); all.items = all.items.concat(p.items); ['past', 'later', 'bad', 'once'].forEach(function (k) { all[k] += p[k]; }); });
      if (!t.some(function (x) { return /BEGIN:VCALENDAR/.test(x); })) throw new Error('カレンダーのファイル（.ics）ではないようです');
      return impCheck(all.items).then(function (rows) { impRows = rows; impDraw(all); });
    }).catch(function (e) { $('iSum').textContent = ''; if (!$('iMsg').textContent) $('iMsg').textContent = '読めませんでした：' + explain(e); });
  };
  function impWhen(x) {
    var d = x.start.slice(0, 10), y = d.slice(0, 4) === Core.now().date.slice(0, 4) ? '' : d.slice(0, 4) + '年', last = Core.addDays(x.end.slice(0, 10), -1);
    return y + Core.dateLabel(d) + ' ' + (x.allDay ? (last > d ? '〜' + Core.dateLabel(last) + ' ' : '') + '終日' : x.start.slice(11, 16).replace(/^0/, ''));
  }
  function impDraw(all) {
    var box = $('iList'), fresh = impRows.filter(function (r) { return r.items.length; }), dup = impRows.reduce(function (n, r) { return n + r.dup; }, 0), notes = [];
    box.textContent = '';
    fresh.forEach(function (r) {
      var l = document.createElement('label'), c = document.createElement('input'); l.className = 'i-row'; c.type = 'checkbox'; c.checked = true; c.onchange = impCount; r.box = c; l.appendChild(c);
      var b = el('', '', l); el('i-name', r.title, b); el('note', impWhen(r.items[0]) + (r.items.length > 1 ? '　ほか' + (r.items.length - 1) + '回' : ''), b); box.appendChild(l);
    });
    var twin = impRows.reduce(function (n, r) { return n + r.twin; }, 0);
    if (twin) notes.push('ファイルの中で、名前と日時が同じ予定を1つにまとめました：' + twin + '件');
    if (dup) notes.push('手帳にもうある予定：' + dup + '件（入れません）');
    if (all.later) notes.push('1年より先の予定：' + all.later + '件（入れません）');
    if (all.once) notes.push('くり返しの決まりを読めず、1回目だけを出した予定：' + all.once + '件');
    if (all.bad) notes.push('⚠ 日時を読めなかった予定：' + all.bad + '件。Yahoo! の画面で確かめてください');
    $('iSum').textContent = (fresh.length ? '' : '新しく入れる予定はありません。\n') + notes.join('\n');
    $('iPick').hidden = $('iGo').hidden = !fresh.length; impCount();
  }
  function impChosen() { return impRows.reduce(function (a, r) { return a.concat(r.box && r.box.checked ? r.items : []); }, []); }
  function impCount() { var n = impChosen().length; $('iGo').textContent = n ? '選んだ' + n + '件を入れる' : '予定を選んでください'; $('iGo').disabled = !n; }
  function impAll(on) { impRows.forEach(function (r) { if (r.box) r.box.checked = on; }); impCount(); }
  $('iAll').onclick = function () { impAll(true); }; $('iNone').onclick = function () { impAll(false); };
  $('iGo').onclick = function () {
    if (!impRun) {
      var list = impChosen(), batch = hex(24); if (!list.length) return;
      if (list.length > 2000) { $('iMsg').textContent = '1回に入れられるのは2000件までです。いらない予定を外してください'; return; }
      impRun = { batch: batch, at: 0, list: list.map(function (x, i) { return { id: batch + ('000' + i.toString(32)).slice(-4), key: x.key, series: x.series, title: x.title, comment: x.comment, location: x.location, allDay: x.allDay, start: x.start, end: x.end }; }) };
    }
    working($('importer'), true); $('iList').querySelectorAll('input').forEach(function (c) { c.disabled = true; }); $('iFile').disabled = true; $('iMsg').textContent = '';
    (function step() {
      if (impRun.at >= impRun.list.length) return Promise.resolve();
      $('iGo').textContent = '入れています… ' + impRun.at + ' / ' + impRun.list.length;
      return ask('importEvents', { batch: impRun.batch, items: impRun.list.slice(impRun.at, impRun.at + 15) }).then(function (r) {
        impRun.at += r.done; impUndoShow(r.last); if (r.error) throw new Error(r.error); return step();
      });
    })().then(function () {
      var n = impRun.list.length; impRun = null; impRows = []; $('iList').textContent = ''; $('iPick').hidden = $('iGo').hidden = true; $('iFile').value = '';
      $('iSum').textContent = '✓ ' + n + '件を入れました。手帳で確かめたら、パソコンに保存したファイルは消してください。'; refresh();
    }, function (e) { $('iMsg').textContent = impRun.list.length + '件のうち' + impRun.at + '件まで入りました。止まった理由：' + explain(e) + '\n「続きを入れる」を押すと、残りを入れます。'; refresh(); })
      .then(function () { working($('importer'), false); $('iFile').disabled = false; if (impRun) { $('iGo').textContent = '続きを入れる（残り' + (impRun.list.length - impRun.at) + '件）'; $('iPick').hidden = true; } });
  };
  $('iUndo').onclick = function () { $('iUndoAsk').hidden = false; $('iUndo').hidden = true; };
  $('iUndoNo').onclick = function () { impUndoShow(impLast); };
  $('iUndoYes').onclick = function () {
    var batch = impLast.batch, gone = 0, kept = 0; working($('importer'), true); $('iMsg').textContent = '';
    (function step() {
      return ask('undoImport', { batch: batch }).then(function (r) { gone += r.removed; kept = r.kept; $('iUndoText').textContent = '消しています… ' + gone + '件'; if (r.left && r.removed) return step(); });
    })().then(function () { impRun = null; impRows = []; $('iList').textContent = ''; $('iPick').hidden = $('iGo').hidden = true; $('iFile').value = ''; impUndoShow(null); $('iSum').textContent = '取り込んだ' + gone + '件を消して、元に戻しました。' + (kept ? '\nほかの人が関わる予定' + kept + '件は残しました。' : ''); refresh(); },
      function (e) { impUndoShow(impLast); $('iMsg').textContent = gone + '件まで消しました。もう一度押すと続きを消します：' + explain(e); }).then(function () { working($('importer'), false); });
  };

  /* ---------- 空いている時間を文章にする ---------- */
  var weekData = null, writing = 0;
  [[1, 'この日だけ'], [3, '3日分'], [5, '5日分'], [7, '7日分']].forEach(function (x) { option($('sDays'), x[0], x[1]); });
  [[15, '15分'], [30, '30分'], [60, '1時間'], [90, '1時間30分'], [120, '2時間'], [180, '3時間']].forEach(function (x) { option($('sMin'), x[0], x[1] + '以上'); });
  $('sDays').value = 7; $('sMin').value = 60;
  $('sShare').hidden = !navigator.share;
  $('free').onclick = function () {
    openSettings(false);
    var today = Core.now().date, first = week ? Core.weekStart(date) : date;
    $('sFrom').min = today; $('sFrom').value = first < today ? today : first;
    weekData = null; $('sender').showModal(); write();
  };
  function write() {
    var from = $('sFrom').value, mine = ++writing; if (!from) return;
    $('sMsg').textContent = '';
    if (weekData && weekData.date === from) { fillText(); return; }
    $('sText').value = '調べています…'; $('sCopy').disabled = $('sShare').disabled = true;
    ask('getWeek', { date: from }).then(function (r) {
      if (mine !== writing) return;
      weekData = r; fillText();
    }).catch(function (e) { if (mine === writing) { $('sText').value = ''; $('sMsg').textContent = '調べられませんでした：' + explain(e); } });
  }
  function fillText() {
    var t = Core.freeText(weekData, weekData.date, Number($('sDays').value), weekData.settings, { min: Number($('sMin').value), skipWeekend: $('sSkip').checked, now: Core.now() });
    $('sText').value = t; $('sMsg').textContent = t ? '' : 'この条件に合う空きがありません。日数や長さを変えてください';
    $('sCopy').disabled = $('sShare').disabled = !t;
  }
  ['sFrom', 'sDays', 'sMin', 'sSkip'].forEach(function (id) { $(id).onchange = write; });
  $('sClose').onclick = function () { $('sender').close(); };
  $('sCopy').onclick = function () {
    function done() { $('sCopy').textContent = 'コピーしました'; setTimeout(function () { $('sCopy').textContent = 'コピー'; }, 2000); }
    function byHand() { $('sText').select(); if (document.execCommand('copy')) done(); else $('sMsg').textContent = 'コピーできませんでした。文章を長押しして選び、コピーしてください'; }
    if (navigator.clipboard) navigator.clipboard.writeText($('sText').value).then(done, byHand); else byHand();
  };
  $('sShare').onclick = function () { navigator.share({ text: $('sText').value }).catch(function () { /* やめたとき */ }); };

  function drawNow() {
    var line = $('timeline'), old = line.querySelector('.now'), n = Core.now(), d = line.dataset;
    if (old) old.remove();
    if (!line.firstChild || n.minute < d.first || n.minute > d.last) return;
    var i = Math.round((Date.parse(n.date) - Date.parse(d.from)) / 86400000);
    if (i < 0 || i >= d.days) return;
    el('now', '', line.querySelectorAll('.col')[i]).style.top = (n.minute - d.first) * d.px + 'px';
  }

  /* ---------- 操作 ---------- */
  function go(d) { date = d; refresh(); }
  function setView(v, d) { view = v; week = v === 'week'; month = v === 'month'; keep('techou.view', v); scrolled = false; window.scrollTo(0, 0); go(d || date); }
  $('toDay').onclick = function () { if (week || month) setView('day'); };
  $('toWeek').onclick = function () { if (!week) setView('week'); };
  $('toMonth').onclick = function () { if (!month) setView('month'); };
  $('prev').onclick = function () { go(month ? Core.addMonths(date, -1) : Core.addDays(date, week ? -7 : -1)); };
  $('next').onclick = function () { go(month ? Core.addMonths(date, 1) : Core.addDays(date, week ? 7 : 1)); };
  $('today').onclick = function () { scrolled = false; go(Core.now().date); };
  $('reload').onclick = function () { refresh(); if (document.body.classList.contains('both')) updateTasks(); };
  $('date').onchange = function () { if (this.value) go(this.value); else this.value = date; };
  $('date').onclick = function () { try { this.showPicker(); } catch (e) { /* 使えないブラウザはそのまま */ } };

  /* ---------- 設定 ---------- */
  var HUES = [[25, '赤'], [55, '橙'], [90, '黄'], [125, '黄緑'], [150, '緑'], [195, '青緑'], [250, '青'], [295, '紫'], [340, '桃']];
  function catRow(c) {
    var row = el('cat', '', $('cats')); row.dataset.id = c.id;
    var dot = el('dot', '', row);
    var name = document.createElement('input'); name.type = 'text'; name.maxLength = 20; name.value = c.name; name.setAttribute('aria-label', '種類の名前');
    var hue = document.createElement('select'); hue.setAttribute('aria-label', '色');
    HUES.forEach(function (h) { option(hue, h[0], h[1]); });
    hue.value = c.hue; if (!hue.value) { option(hue, c.hue, 'そのほか'); hue.value = c.hue; }
    hue.onchange = function () { dot.style.setProperty('--h', hue.value); }; hue.onchange();
    var del = document.createElement('button'); del.textContent = '×'; del.setAttribute('aria-label', (c.name || '新しい種類') + 'を消す');
    del.onclick = function () { row.remove(); $('catAdd').disabled = false; };
    row.appendChild(name); row.appendChild(hue); row.appendChild(del);
    var words = document.createElement('input'); words.type = 'text'; words.className = 'words'; words.placeholder = '自動で付ける言葉（例：外来、会議）';
    words.setAttribute('aria-label', (c.name || '新しい種類') + 'に自動で付ける言葉'); words.value = (c.words || []).join('、'); row.appendChild(words);
    $('catAdd').disabled = $('cats').children.length >= 12;
    return name;
  }
  $('catAdd').onclick = function () {
    var used = Array.prototype.map.call($('cats').querySelectorAll('select'), function (s) { return Number(s.value); });
    var free = HUES.filter(function (h) { return used.indexOf(h[0]) < 0; })[0] || HUES[0];
    catRow({ id: 'c' + newId().slice(0, 12), name: '', hue: free[0] }).focus();
  };
  function fillPrefs() {
    $('prefs').hidden = !prefs; if (!prefs) return;
    $('cats').textContent = ''; $('catAdd').disabled = false; prefs.categories.forEach(catRow);
    $('pFrom').textContent = $('pTo').textContent = $('pBuffer').textContent = '';
    for (var m = 0; m <= 1440; m += 30) { if (m < 1440) option($('pFrom'), m, Core.hm(m)); if (m) option($('pTo'), m, Core.hm(m)); }
    [5, 10, 15, 20, 30, 45, 60].forEach(function (b) { option($('pBuffer'), b, '前後' + b + '分'); });
    $('pFrom').value = prefs.dayFrom; $('pTo').value = prefs.dayTo; $('pBuffer').value = prefs.buffer;
    fillTaskCats();
    $('peopleBox').hidden = !prefs.peopleWords; $('pPeople').value = (prefs.peopleWords || []).join('、');
    $('pBiz').value = prefs.bizUrl || ''; $('prefMsg').textContent = '';
  }
  $('prefSave').onclick = function () {
    var s = { dayFrom: Number($('pFrom').value), dayTo: Number($('pTo').value), buffer: Number($('pBuffer').value), bizUrl: $('pBiz').value.trim(), taskCats: readTaskCats() };
    if (prefs.peopleWords) s.peopleWords = $('pPeople').value.split(/[、,，]+/).map(function (w) { return w.trim(); }).filter(String);
    s.categories = Array.prototype.map.call($('cats').children, function (row) {
      return { id: row.dataset.id, name: row.querySelector('input').value.trim(), hue: Number(row.querySelector('select').value),
        words: row.querySelector('.words').value.split(/[、,，]+/).map(function (w) { return w.trim(); }).filter(String) };
    });
    if (s.categories.some(function (c) { return !c.name; })) { $('prefMsg').textContent = '名前が空の種類があります。名前を入れるか、× で消してください'; return; }
    if (s.dayTo - s.dayFrom < 60) { $('prefMsg').textContent = '数え終わりは、数え始めの1時間以上あとにしてください'; return; }
    working($('prefs'), true); $('prefMsg').textContent = '';
    ask('saveSettings', { settings: s }).then(function (r) {
      prefs = r.settings;
      if (r.settings.bizUrl === undefined) throw new Error('種類と色は保存しましたが、' + OLD_GAS);   // 古い GAS は、言葉と URL を捨ててしまう
      openSettings(false); refresh();
    })
      .catch(function (e) { $('prefMsg').textContent = (/^種類と色は/.test(e.message) ? '' : '保存できませんでした：') + explain(e); })
      .then(function () { working($('prefs'), false); $('catAdd').disabled = $('cats').children.length >= 12; });
  };

  function openSettings(open) {
    $('settings').hidden = !open; $('gear').setAttribute('aria-expanded', String(open));
    if (open) { fillPrefs(); $('url').value = load(KEY_URL); $('token').value = load(KEY_TOKEN); $('saveMsg').textContent = ''; window.scrollTo(0, 0); }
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
    if (!document.hidden && ready() && !saving && Date.now() - loadedAt > 60000) { refresh(); if (!$('tasks').hidden) updateTasks(); }
  });
  setInterval(drawNow, 60000);

  /* ---------- 新しい画面を自動で読む ----------
   * version.txt（いつも公開中の版）と、この画面の版を比べる。違えば、全部のファイルを読み直してから開き直す。
   * 書いている途中・保存の途中では開き直さない。同じ版で何度も開き直さないよう、10分は間をあける */
  var FILES = ['./', 'index.html', 'task/', 'task/index.html', 'core.js', 'techou.js', 'techou.css', 'sugoroku.html', 'sugoroku.js', 'sugoroku.css'];
  var env = window.TECHOU_UPDATE || { fetch: function (u, o) { return fetch(u, o); }, reload: function () { location.reload(); }, on: !window.TECHOU_TRANSPORT };
  var checkedAt = 0, waiting = '';
  function inUse() {
    return saving || !!placing || !!pending || !!$('tNew').value || !$('settings').hidden || !$('undo').hidden || !!document.querySelector('dialog[open], .dragging');
  }
  function checkVersion() {
    if (!env.on || document.hidden || Date.now() - checkedAt < 60000) return Promise.resolve();
    checkedAt = Date.now();
    var mine = document.querySelector('meta[name=app-version]').content;
    return env.fetch('version.txt?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('version'); return r.text();
    }).then(function (t) {
      t = t.trim();
      if (!/^[0-9a-f]{12}$/.test(t) || t === mine) { waiting = ''; return; }
      var last = (load('techou.update') || '').split(' ');
      if (last[0] === t && Date.now() - Number(last[1]) < 600000) return;
      waiting = t; return applyUpdate();
    }).catch(function () { /* 電波がないときなどは、次の機会に確かめる */ });
  }
  function applyUpdate() {
    if (!waiting || inUse()) return Promise.resolve();
    var v = waiting; waiting = '';
    return Promise.all(FILES.map(function (f) {
      return env.fetch(f, { cache: 'reload' }).then(function (r) { if (!r.ok) throw new Error(f); });
    })).then(function () {
      if (inUse()) { waiting = v; return; }   // 読んでいる間に書き始めていたら、あとにする
      keep('techou.update', v + ' ' + Date.now()); env.reload();
    });
  }
  document.addEventListener('visibilitychange', checkVersion);
  setInterval(function () { if (waiting) applyUpdate().catch(function () {}); else checkVersion(); }, 60000);
  if (window.TECHOU_UPDATE) { env.check = function () { checkedAt = 0; return checkVersion(); }; env.apply = applyUpdate; }   // 試験用
  checkVersion();
  // タスクのアイコンから開いたとき（task/index.html）は、はじめからタスクを出す
  if (document.body.dataset.start === 'tasks' && ready()) { tasksOn(true); showPage('tasks'); }
  refresh();
})();
