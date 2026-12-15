// 手帳アプリ：1日の画面（Phase 1 手順2。見る・追加・変更・削除）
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
    ask('getDay', { date: want }).then(function (r) {
      if (mine !== request) return;          // 途中で別の日に移ったら捨てる
      loadedAt = Date.now(); shown = want;
      render(r);
      $('day').classList.remove('loading');
    }).catch(function (e) {
      if (mine !== request) return;
      clear();
      $('day').classList.remove('loading');
      $('summary').textContent = '';
      $('message').textContent = '予定を読めませんでした：' + explain(e);
    });
  }

  function clear() { shown = null; $('allday').textContent = ''; $('timeline').textContent = ''; $('timeline').style.height = ''; }

  /* ---------- 表示 ---------- */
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
  function render(r) {
    clear(); shown = r.date;
    var main = [], side = [];
    function take(list, kind, into) {
      (list || []).forEach(function (ev) {
        var title = (kind === 'fixed' ? '🔒' : '') + ev.title;
        if (ev.allDay) {
          var d = el(ev.free ? 'free' : kind, title, $('allday'));
          press(d, function () { detail(ev, kind, '終日'); });
          return;
        }
        var s = Core.span(ev, r.date);
        var seen = Math.max(s.end, s.start + 15);   // 短い予定も15分の高さで見せる
        (ev.free ? side : into).push({ start: s.start, end: seen, real: s, kind: kind, look: ev.free ? 'free' : kind, title: title, ev: ev });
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
        var n = el('ev ' + x.look + (tall < 36 ? ' short' : tall < 44 ? ' mid' : ''), '', box);
        var time = document.createElement('time');
        time.textContent = Core.hm(x.real.start) + '–' + Core.hm(x.real.end);
        n.appendChild(time); n.appendChild(document.createTextNode(x.title));
        press(n, function () { detail(x.ev, x.kind, when(x.ev)); });
        place(n, x.start, x.end);
        n.style.left = 100 * x.lane / x.lanes + '%'; n.style.width = 'calc(' + 100 / x.lanes + '% - 2px)';
      });
    }
    var free = Core.gaps(main.map(function (x) { return x.real; }), DAY_FROM, DAY_TO);
    var total = 0;
    free.forEach(function (g) {
      total += g.end - g.start;
      var n = el('gap', '空き ' + Core.duration(g.end - g.start), area);
      n.setAttribute('aria-label', Core.hm(g.start) + 'から ' + n.textContent + '。予定を追加');
      press(n, function (e) {                 // 押した高さの時刻から始める
        var at = e && e.detail ? g.start + Math.floor((e.clientY - n.getBoundingClientRect().top) / PX / 15) * 15 : g.start;
        at = Math.max(g.start, Math.min(at, g.end - 15));
        edit(null, 'block', at, Math.min(30, g.end - at));
      });
      place(n, g.start, g.end);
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
  ['detail', 'editor'].forEach(function (id) {
    $(id).addEventListener('cancel', function (e) { if (this.dataset.busy) e.preventDefault(); });
  });

  function plain(html) { return new DOMParser().parseFromString(html.replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n'), 'text/html').body.textContent; }
  function hasTags(s) { return /<\/?[a-z][^>]*>/i.test(s); }
  function remindText(r) {
    if (!r || r.useDefault) return '通知：カレンダーのいつもの設定';
    if (!r.minutes.length) return '通知：なし';
    return '通知：' + r.minutes.map(function (m) { return m % 1440 === 0 ? m / 1440 * 24 + '時間前' : m % 60 === 0 ? m / 60 + '時間前' : m + '分前'; }).join('・');
  }

  var open = null;   // いま詳しく見ている予定
  function detail(ev, kind, time) {
    open = { ev: ev, kind: kind };
    var names = { fixed: '🔒 動かせない予定（固定）', block: '動かせる予定（ブロック）', other: '見るだけの予定' };
    var lines = [time, names[kind] + (ev.calendar ? '：' + ev.calendar : '')];
    if (ev.free) lines.push(ev.free + 'なので、空き時間に数えています');
    if (kind !== 'other') lines.push(remindText(ev.reminders));
    if (ev.comment) lines.push('', hasTags(ev.comment) ? plain(ev.comment) : ev.comment);
    if (ev.locked) lines.push('', ev.locked + 'なので、ここでは見るだけです。直すときは Google カレンダーを使ってください');
    $('dTitle').textContent = ev.title;
    $('dText').textContent = lines.join('\n');
    $('dError').textContent = '';
    $('dEdit').hidden = $('dDelete').hidden = kind === 'other' || !!ev.locked;
    confirmDelete(false);
    $('detail').showModal();
  }
  function confirmDelete(on) { $('dNormal').hidden = on; $('dConfirm').hidden = !on; }
  $('dClose').onclick = function () { $('detail').close(); };
  $('dEdit').onclick = function () { $('detail').close(); edit(open.ev, open.kind); };
  $('dDelete').onclick = function () { confirmDelete(true); $('dNo').focus(); };
  $('dNo').onclick = function () { confirmDelete(false); };
  $('dYes').onclick = function () {
    var t = open; working($('detail'), true); $('dError').textContent = '';
    ask('deleteEvent', { kind: t.kind, id: t.ev.id, etag: t.ev.etag }).then(function () {
      $('detail').close(); offerUndo(t); refresh();
    }).catch(function (e) { $('dError').textContent = '消せたか確かめられませんでした：' + explain(e); confirmDelete(false); })
      .then(function () { working($('detail'), false); });
  };

  /* ---------- 元に戻す（最後に消した1つだけ） ---------- */
  var removed = null;
  function offerUndo(t) {
    removed = t; $('undo').hidden = !t; $('undoBtn').hidden = false;
    if (t) $('undoText').textContent = '消しました：' + t.ev.title;
  }
  $('undoClose').onclick = function () { offerUndo(null); };
  $('undoBtn').onclick = function () {
    var t = removed; working($('undo'), true); $('undoText').textContent = '戻しています…';
    ask('restoreEvent', { kind: t.kind, id: t.ev.id }).then(function () {
      offerUndo(null); go(Core.local(t.ev.start).date);
    }).catch(function (e) { $('undoText').textContent = '戻せませんでした：' + explain(e); })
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

  function newId() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function kindNow() { return draft.ev ? draft.kind : $('eForm').elements.kind.value; }
  function showNote() {
    var fixed = kindNow() === 'fixed', mine = !draft.ev || draft.ev.mark.app === 'techou';
    $('eRemindBox').hidden = !(fixed && !mine);
    $('eNote').textContent = !fixed ? '動かせる予定には通知を付けません。' : mine ? '通知が3つ付きます（24時間前・1時間前・15分前）。' : '';
  }
  $('eKind').onchange = showNote;

  function edit(ev, kind, start, minutes) {
    if (ev && ev.comment === undefined) { $('message').textContent = OLD_GAS; window.scrollTo(0, 0); return; }
    var at = ev ? Core.local(ev.start) : { date: date, minute: start };
    var len = ev ? (Date.parse(ev.end) - Date.parse(ev.start)) / 60000 : minutes;
    draft = { ev: ev, kind: kind, id: ev ? ev.id : newId(), was: ev && { title: ev.title, date: at.date, start: at.minute, len: len, comment: ev.comment } };
    $('eHead').textContent = ev ? '予定を直す' : '予定を追加';
    $('eTitle').value = ev ? ev.title : '';
    $('eKind').hidden = !!ev; $('eForm').elements.kind.value = kind;
    $('eDate').value = at.date; fillStart(at.minute); fillLength(len);
    var rich = !!ev && hasTags(ev.comment);
    $('eComment').value = ev ? (rich ? plain(ev.comment) : ev.comment) : '';
    $('eComment').readOnly = rich; $('eCommentNote').hidden = !rich;
    $('eRemind').checked = false; $('eError').textContent = '';
    showNote();
    $('editor').showModal();
    if (!ev) $('eTitle').focus();
  }
  $('eCancel').onclick = function () { $('editor').close(); };

  $('eForm').onsubmit = function (e) {
    e.preventDefault();
    if ($('editor').dataset.busy) return;
    var title = $('eTitle').value.trim(), start = Number($('eStart').value), len = Number($('eLen').value);
    if (!title) { $('eError').textContent = '名前を入れてください'; $('eTitle').focus(); return; }
    var day = $('eDate').value, comment = $('eComment').value, was = draft.was;
    var body = { kind: kindNow(), id: draft.id };
    if (was) {                               // 変えた項目だけを送る
      body.etag = draft.ev.etag;
      if (title !== was.title) body.title = title;
      if (!$('eComment').readOnly && comment !== was.comment) body.comment = comment;
    } else { body.title = title; body.comment = comment; }
    if (!was || day !== was.date || start !== was.start || len !== was.len) {
      if (start % 15 || len % 15) { $('eError').textContent = '日時を変えるときは、開始と長さを15分単位で選んでください'; return; }
      body.date = day; body.time = ('0' + Core.hm(start)).slice(-5); body.minutes = len;
    }
    if ($('eRemind').checked && !$('eRemindBox').hidden) body.remind = true;
    if (was && Object.keys(body).length === 3) { $('editor').close(); return; }   // 何も変えていない
    working($('editor'), true); $('eSave').textContent = '保存中…'; $('eError').textContent = '';
    ask(was ? 'updateEvent' : 'createEvent', body).then(function () {
      $('editor').close(); go(day);
    }).catch(function (err) { $('eError').textContent = '保存できたか確かめられませんでした：' + explain(err); })
      .then(function () { working($('editor'), false); $('eSave').textContent = '保存'; });
  };

  $('add').onclick = function () {
    if (!ready()) { openSettings(true); return; }
    var n = Core.now(), start = date === n.date ? Math.min(Math.ceil(n.minute / 15) * 15, 1425) : 9 * 60;
    edit(null, 'block', start, 30);
  };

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
