// 手帳アプリ：時刻と空き時間の計算（画面に触らない部分だけ。自動テストの対象）
// 時刻は「その日の0時からの分」で扱う。日本時間だけを想定
var Core = (function () {
  'use strict';
  var STEP = 15, DAY = 1440;

  function dayStart(date) { return Date.parse(date + 'T00:00:00+09:00'); }
  function clamp(n) { return Math.max(0, Math.min(DAY, n)); }

  // 予定 → その日の中での開始・終了（日をまたぐ分は切る）
  function span(ev, date) {
    var z = dayStart(date);
    return { start: clamp((Date.parse(ev.start) - z) / 60000), end: clamp((Date.parse(ev.end) - z) / 60000) };
  }

  // busy の間の空き。15分単位で内側に丸める
  function gaps(busy, from, to) {
    var out = [], at = from;
    function push(a, b) {
      a = Math.ceil(a / STEP) * STEP; b = Math.floor(b / STEP) * STEP;
      if (b - a >= STEP) out.push({ start: a, end: b });
    }
    busy.slice().sort(function (a, b) { return a.start - b.start; }).forEach(function (b) {
      if (b.end <= b.start) return;
      if (b.start > at) push(at, Math.min(b.start, to));
      at = Math.max(at, b.end);
    });
    if (at < to) push(at, to);
    return out;
  }

  // 重なる予定を横に分ける。lane＝何列目、lanes＝全部で何列
  function lanes(items) {
    var sorted = items.slice().sort(function (a, b) { return a.start - b.start || b.end - a.end; });
    var group = [], ends = [], groupEnd = -1;
    function close() { group.forEach(function (x) { x.lanes = ends.length; }); group = []; ends = []; }
    sorted.forEach(function (x) {
      if (x.start >= groupEnd) close();
      var i = 0;
      while (i < ends.length && ends[i] > x.start) i++;
      ends[i] = x.end; x.lane = i; group.push(x);
      groupEnd = Math.max(groupEnd, x.end);
    });
    close();
    return sorted;
  }

  function hm(m) { return Math.floor(m / 60) + ':' + ('0' + Math.floor(m % 60)).slice(-2); }
  function parseHM(s) { var p = s.split(':'); return Number(p[0]) * 60 + Number(p[1]); }
  function duration(m) {
    var h = Math.floor(m / 60), r = m % 60;
    return (h ? h + '時間' : '') + (r || !h ? r + '分' : '');
  }
  function addDays(date, n) { return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function dateLabel(date) {
    var d = new Date(date + 'T00:00:00Z');
    return (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日（' + '日月火水木金土'.charAt(d.getUTCDay()) + '）';
  }
  // 日本時間での日付と、0時からの分
  function local(iso) {
    var j = new Date(Date.parse(iso) + 9 * 3600000);
    return { date: j.toISOString().slice(0, 10), minute: j.getUTCHours() * 60 + j.getUTCMinutes() };
  }
  function now() { return local(new Date().toISOString()); }
  function weekStart(date) { return addDays(date, -new Date(date + 'T00:00:00Z').getUTCDay()); }   // 日曜

  // 全角・半角、大文字・小文字、カタカナ・ひらがなの違いをなくす
  function fold(v) {
    return String(v || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  }
  // 名前に入っている言葉から、種類を決める。2つ以上に当てはまるときは、長い言葉を優先し、同じ長さなら設定で上にある種類
  function autoCategory(title, categories) {
    var name = fold(title), best = null, size = 0;
    categories.forEach(function (c) {
      (c.words || []).forEach(function (w) {
        var f = fold(w);
        if (f && f.length > size && name.indexOf(f) >= 0) { best = c; size = f.length; }
      });
    });
    return best;
  }

  // GAS の返事（1日分でも7日分でも）から、1日の表示に要るものを作る
  //   main＝空きから引く予定、side＝見るだけで引かない予定、buffers＝移動・準備時間、gaps＝空き
  function dayModel(r, date, set) {
    var z = dayStart(date), m = { allday: [], main: [], side: [], buffers: [], gaps: [], total: 0 };
    function take(list, kind) {
      (list || []).forEach(function (ev) {
        if (ev.allDay) {
          if (ev.start <= date && date < ev.end) m.allday.push({ ev: ev, kind: kind });
          return;
        }
        var a = (Date.parse(ev.start) - z) / 60000, b = (Date.parse(ev.end) - z) / 60000;
        if (a >= DAY || b < 0 || (b === 0 && a < 0)) return;
        var real = span(ev, date), x = { start: real.start, end: Math.max(real.end, real.start + STEP), real: real, kind: kind, ev: ev };   // 短い予定も15分の高さで見せる
        if (kind === 'other' || ev.free) { m.side.push(x); return; }
        m.main.push(x);
        if (kind === 'fixed' && ev.buffer === 'on') [[a - set.buffer, a], [b, b + set.buffer]].forEach(function (p) {
          var s = clamp(p[0]), e = clamp(p[1]);
          if (e > s) m.buffers.push({ start: s, end: e });
        });
      });
    }
    take(r.fixed, 'fixed'); take(r.blocks, 'block'); take(r.others, 'other');
    // 時間が重なっている予定を、お互いに覚えておく（準備時間どうしの重なりは数えない）
    // 勤務などの長い予定（4時間以上）の間に、昼に休む時間を入れたときは、重なりとしない
    function restIn(a, b) { return a.ev.think === 'on' && b.real.end - b.real.start >= 240 && b.real.start <= a.real.start && a.real.end <= b.real.end; }
    m.main.forEach(function (x) {
      x.clash = m.main.filter(function (y) { return y !== x && !restIn(x, y) && !restIn(y, x) && y.real.start < x.real.end && x.real.start < y.real.end; }).map(function (y) { return y.ev.title; });
    });
    m.gaps = gaps(m.main.map(function (x) { return x.real; }).concat(m.buffers), set.dayFrom, set.dayTo);
    m.gaps.forEach(function (g) { m.total += g.end - g.start; });
    return m;
  }

  // 空いている時間を、そのまま送れる文章にする。予定の名前は入れない
  //   o：min＝最短の長さ（分）、skipWeekend＝土日をのぞく、now＝今（過ぎた時間は書かない）
  function freeText(r, from, count, set, o) {
    var lines = [];
    for (var i = 0; i < count; i++) {
      var d = addDays(from, i), wd = new Date(d + 'T00:00:00Z').getUTCDay();
      if (d < o.now.date || (o.skipWeekend && (wd === 0 || wd === 6))) continue;
      var model = dayModel(r, d, set);
      if (model.allday.some(function (x) { return x.ev.away === 'on'; })) continue;   // 旅行・休みなど
      var list = model.gaps.map(function (g) {
        return { start: d === o.now.date ? Math.max(g.start, Math.ceil(o.now.minute / STEP) * STEP) : g.start, end: g.end };
      }).filter(function (g) { return g.end - g.start >= o.min; });
      if (list.length) lines.push(dateLabel(d) + ' ' + list.map(function (g) { return hm(g.start) + '〜' + hm(g.end); }).join('、'));
    }
    return lines.length ? '次の時間が空いています。\n' + lines.join('\n') : '';
  }

  // 文章を、ふつうの文字とリンクに分ける。http と https だけをリンクにする
  function links(text) {
    var out = [], at = 0, re = /https?:\/\/[!-\x7e]+/gi, m;
    while ((m = re.exec(text))) {
      var url = m[0].replace(/["'<>].*$/, '').replace(/[.,;:!?)\]}]+$/, ''), u;
      try { u = new URL(url); } catch (e) { continue; }
      if (m.index > at) out.push({ text: text.slice(at, m.index) });
      var label = linkLabel(u);
      out.push({ text: url, url: u.href, label: label, video: /^(Zoom|Meet|Teams) /.test(label) });   // video：カメラのマークを付ける
      at = m.index + url.length; re.lastIndex = at;
    }
    if (at < text.length) out.push({ text: text.slice(at) });
    return out;
  }
  // 行き先の名前。まぎらわしい偽のアドレスを「Zoom」と出さないよう、サイトの名前をきちんと比べる
  function linkLabel(u) {
    var h = u.hostname.toLowerCase();
    function is(d) { return h === d || h.slice(-d.length - 1) === '.' + d; }
    if (is('zoom.us')) return 'Zoom を開く';
    if (h === 'meet.google.com') return 'Meet を開く';
    if (h === 'teams.microsoft.com' || h === 'teams.live.com') return 'Teams を開く';
    if (h === 'maps.app.goo.gl' || /^maps\.google\.(com|co\.jp)$/.test(h) || (/^(www\.)?google\.(com|co\.jp)$/.test(h) && /^\/maps(\/|$)/.test(u.pathname)) || (h === 'goo.gl' && /^\/maps\//.test(u.pathname))) return '🗺 地図を開く';
    return '🔗 ' + h + ' を開く';
  }

  // コメントの中から、通知で開きたいリンクを1つ選ぶ。ビデオ会議 → 地図 → そのほか の順
  function mainLink(text) {
    var all = links(text).filter(function (x) { return x.url; });
    return (all.filter(function (x) { return x.video; })[0] || all.filter(function (x) { return /地図/.test(x.label); })[0] || all[0] || { url: '' }).url;
  }
  // 場所の欄 → ボタンにするリンク。住所や店の名前なら、地図で探すリンクにする
  function placeLinks(place) {
    if (!place) return [];
    var all = links(place).filter(function (x) { return x.url; });
    return all.length ? all : [{ text: place, url: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place), label: '🗺 地図を開く', video: false }];
  }

  // タスクを置くときの長さ（分）。かかる時間の目安を15分単位に切り上げる。目安がなければ30分、STEP は15分
  function taskLength(task, step) {
    if (step) return 15;
    return task.estimate ? Math.min(DAY, Math.ceil(task.estimate / STEP) * STEP) : 30;
  }
  // 締切の書き方。late：今日までか、もう過ぎている
  function dueLabel(due, today) {
    if (!due) return null;
    var short = dateLabel(due).replace(/（.*/, '');
    if (due < today) return { text: short + '締切（過ぎています）', late: true };
    if (due === today) return { text: '今日まで', late: true };
    return { text: due === addDays(today, 1) ? '明日まで' : short + 'まで', late: false };
  }

  // 昼に休む時間を置く所。11時〜15時の間で、12時にいちばん近い空き。なければ null
  //   4時間以上の長い予定（勤務など）でふさがっているときは、その間に置く。inside にその予定の名前を入れる
  function quietSlot(m, now, minutes) {
    var LONG = 240, FROM = 660, TO = 900, NOON = 720, from = Math.max(FROM, Math.ceil(now / STEP) * STEP);
    function pick(busy) {
      var best = null;
      gaps(busy, from, TO).forEach(function (g) {
        var z = g.end - minutes; if (z < g.start) return;
        var at = Math.max(g.start, Math.min(NOON, z));
        if (best === null || Math.abs(at - NOON) < Math.abs(best - NOON)) best = at;
      });
      return best;
    }
    function real(x) { return x.real; }
    var long = m.main.filter(function (x) { return x.real.end - x.real.start >= LONG; }), at = pick(m.main.map(real).concat(m.buffers));
    if (at !== null) return { start: at, inside: '' };
    at = pick(m.main.filter(function (x) { return long.indexOf(x) < 0; }).map(real));
    var over = at === null ? null : long.filter(function (x) { return x.real.start < at + minutes && at < x.real.end; })[0];
    return over ? { start: at, inside: over.ev.title } : null;
  }

  // 月を n だけ動かす。その日がない月では、月の最後の日にする
  function addMonths(date, n) {
    var y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)) - 1 + n, end = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(Number(date.slice(8)), end))).toISOString().slice(0, 10);
  }

  // GAS の返事（日曜から始まる4〜6週）から、月の画面に要るものを作る。出すのは固定の予定だけ
  //   min＝名前を出す長さ（分）。終日・⭐・「月に出す」は短くても出す
  //   weeks[].days[]：lines＝くり返しの予定（細い線）、more＝名前も線も出していない数、room＝いちばん長い空き（分）
  //   weeks[].bars[]：from・to＝何列目から何列目まで、lane＝上から何段目、before・after＝前後の週に続くか
  var LANES = 3;
  function monthModel(r, set, min, now) {
    var end = addDays(r.date, r.days), times = {}, list = [], weeks = [];
    (r.fixed || []).forEach(function (ev) { if (ev.series) times[ev.series] = (times[ev.series] || 0) + 1; });
    (r.fixed || []).forEach(function (ev) {
      if (ev.free) return;
      var len = ev.allDay ? DAY : (Date.parse(ev.end) - Date.parse(ev.start)) / 60000, from = ev.allDay ? ev.start : local(ev.start).date;
      // 夜をまたぐだけの予定（24時間より短い）は、始まりの日だけに出す
      var to = ev.allDay ? addDays(ev.end, -1) : len < DAY ? from : local(new Date(Date.parse(ev.end) - 60000).toISOString()).date;
      if (to < r.date || from >= end) return;
      var how = ev.month === 'on' ? 'name' : ev.series && times[ev.series] >= 3 ? 'line' : ev.allDay || Number(ev.mark.matrix) === 2 || len >= min ? 'name' : 'more';
      list.push({ ev: ev, from: from, to: to, how: how });
    });
    list.sort(function (a, b) {
      var x = a.to > a.from, y = b.to > b.from;
      return (y - x) || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) || (b.ev.allDay - a.ev.allDay) || (Date.parse(a.ev.start) - Date.parse(b.ev.start));
    });
    for (var w = 0; w < r.days / 7; w++) {
      var week = { days: [], bars: [] }, sun = addDays(r.date, w * 7), used = [];
      for (var i = 0; i < 7; i++) {
        var d = addDays(sun, i), m = dayModel(r, d, set), room = 0;
        if (d >= now.date && !m.allday.some(function (x) { return x.ev.away === 'on'; })) m.gaps.forEach(function (g) {
          room = Math.max(room, g.end - (d === now.date ? Math.max(g.start, Math.ceil(now.minute / STEP) * STEP) : g.start));
        });
        week.days.push({ date: d, inMonth: d.slice(0, 7) === r.month, lines: [], more: 0, room: room, names: [],
          note: m.allday.filter(function (x) { return x.kind === 'other' && /祝日|holiday/i.test(x.ev.calendar || ''); }).map(function (x) { return x.ev.title; }).join('・') });
        used.push([]);
      }
      list.forEach(function (x) {
        var a = Math.round((Date.parse(x.from) - Date.parse(sun)) / 86400000), b = Math.round((Date.parse(x.to) - Date.parse(sun)) / 86400000), k, lane = 0;
        if (b < 0 || a > 6) return;
        var before = a < 0, after = b > 6; a = Math.max(0, a); b = Math.min(6, b);
        if (x.how === 'name') {
          for (; lane < LANES; lane++) { for (k = a; k <= b && !used[k][lane]; k++); if (k > b) break; }
          if (lane < LANES) week.bars.push({ ev: x.ev, from: a, to: b, lane: lane, before: before, after: after });
        }
        for (k = a; k <= b; k++) {
          if (x.how === 'line') week.days[k].lines.push(x.ev);
          else if (x.how === 'name' && lane < LANES) { used[k][lane] = true; week.days[k].names.push(x.ev.title); }
          else week.days[k].more++;
        }
      });
      weeks.push(week);
    }
    return weeks;
  }

  /* ---------- 秘書（Claude）に相談するときに渡す文章 ----------
   * 渡すのは、時刻・予定の名前・動かせない印・空き時間だけ。メモ、場所、共有カレンダーの予定、辞退した予定は入れない */
  function consultDay(r, date, set, now) {
    var m = dayModel(r, date, set), items = [];
    function add(ev, kind, time) { items.push({ time: time, title: String(ev.title || '').replace(/\s+/g, ' ').trim() || '名前なし', fixed: kind === 'fixed' || !!ev.locked }); }
    m.allday.forEach(function (x) { if (x.kind !== 'other' && !x.ev.free) add(x.ev, x.kind, '終日'); });
    m.main.slice().sort(function (a, b) { return a.real.start - b.real.start || a.real.end - b.real.end; }).forEach(function (x) {
      var before = Date.parse(x.ev.start) < dayStart(date), after = Date.parse(x.ev.end) > dayStart(date) + DAY * 60000;
      add(x.ev, x.kind, (before ? '前の日から' : hm(x.real.start)) + '–' + (after ? '次の日まで' : hm(x.real.end)));
    });
    return { date: date, items: items, gaps: m.gaps.map(function (g) {
      return { start: date === now.date ? Math.max(g.start, Math.ceil(now.minute / STEP) * STEP) : g.start, end: g.end };
    }).filter(function (g) { return g.end - g.start >= STEP; }) };
  }
  function consultLine(x, hide) { return '・' + x.time + ' ' + (hide ? '予定あり' : x.title) + (x.fixed ? '【動かせない】' : ''); }
  function consultText(days, now) {
    var out = ['秘書として、今日の相談をお願いします。', '', '今は ' + dateLabel(now.date) + ' ' + hm(now.minute) + ' です。'];
    days.forEach(function (d, i) {
      var name = i ? '明日' : '今日';
      out.push('', '■ ' + name + '（' + dateLabel(d.date).replace(/（(.)）/, '・$1') + '）の予定');
      if (!d.items.length) out.push('予定はありません');
      d.items.forEach(function (x) { out.push(consultLine(x, x.hide)); });
      if (!i) out.push('', '■ 今日の空き時間（移動・準備の時間は引いてあります）', d.gaps.length ? d.gaps.map(function (g) { return '・' + hm(g.start) + '–' + hm(g.end) + '（' + duration(g.end - g.start) + '）'; }).join('\n') : '空きはありません');
    });
    out.push('', '■ お願い', '・今日の流れ、休む時間、次にやること1つを提案してください。',
      '・人と会う予定が2日続くとき、または1日に3件以上あるときは、考える時間を多めにしてください。',
      '・「予定あり」は、名前を伏せた予定です。中身は聞かないでください。',
      '・相談が終わったら、最後に「手帳に入れるもの」という見出しを付けて、新しく入れると決まったことだけを、1行に1つ、5つまでで書いてください。日付、始まりの時刻、長さ、名前、動かせるかどうかを入れ、人の名前は書かないでください。');
    return out.join('\n');
  }
  // 相談の答えから「手帳に入れるもの」のところだけを取り出す。見出しがなければ lines は null
  function answerLines(text) {
    var all = String(text || '').split(/\r?\n/), at = -1;
    all.forEach(function (l, i) { if (/^[\s#*■【「『・-]*手帳に入れるもの[\s*】」』:：]*$/.test(l)) at = i; });
    if (at < 0) return null;
    var out = [];
    for (var i = at + 1; i < all.length; i++) {
      var l = all[i].trim();
      if (/^(#|■|-{3,}|\*{3,})/.test(l)) break;
      l = l.replace(/^([-*•・]|\d+[.)．、])\s*/, '').replace(/\*\*/g, '').trim();
      if (l) out.push(l);
    }
    return out;
  }

  /* ---------- 新月と満月、すごろくの地図 2026-12-31 ----------
   * 月の時刻は計算で出す（Meeus の式。誤差は1分ほど）。2027年分は国立天文台の暦要項と照らし合わせてある（自動テスト） */
  function moonAt(k) {                       // k：整数＝新月、+0.5＝満月。日本時間の { date, minute }
    var full = k % 1 !== 0, T = k / 1236.85, R = Math.PI / 180, E = 1 - 0.002516 * T - 0.0000074 * T * T;
    var M = (2.5534 + 29.1053567 * k - 0.0000014 * T * T) * R, N = (201.5643 + 385.81693528 * k + 0.0107582 * T * T) * R;
    var F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T) * R, O = (124.7746 - 1.56375588 * k + 0.0020672 * T * T) * R, s = Math.sin;
    var d = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T;
    d += (full ? -0.40614 : -0.4072) * s(N) + (full ? 0.17302 : 0.17241) * E * s(M) + (full ? 0.01614 : 0.01608) * s(2 * N) + (full ? 0.01043 : 0.01039) * s(2 * F)
      + (full ? 0.00734 : 0.00739) * E * s(N - M) - (full ? 0.00515 : 0.00514) * E * s(N + M) + (full ? 0.00209 : 0.00208) * E * E * s(2 * M)
      - 0.00111 * s(N - 2 * F) - 0.00057 * s(N + 2 * F) + 0.00056 * E * s(2 * N + M) - 0.00042 * s(3 * N) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F)
      - 0.00024 * E * s(2 * N - M) - 0.00017 * s(O) - 0.00007 * s(N + 2 * M) + 0.00004 * s(2 * N - 2 * F) + 0.00004 * s(3 * M) + 0.00003 * s(N + M - 2 * F)
      + 0.00003 * s(2 * N + 2 * F) - 0.00003 * s(N + M + 2 * F) + 0.00003 * s(N - M + 2 * F) - 0.00002 * s(N - M - 2 * F) - 0.00002 * s(3 * N + M) + 0.00002 * s(4 * N);
    [[325, 299.77, 0.107408], [165, 251.88, 0.016321], [164, 251.83, 26.651886], [126, 349.42, 36.412478], [110, 84.66, 18.206239], [62, 141.74, 53.303771], [60, 207.14, 2.453732],
     [56, 154.84, 7.30686], [47, 34.52, 27.261239], [42, 207.19, 0.121824], [40, 291.34, 1.844379], [37, 161.72, 24.198154], [35, 239.56, 25.513099], [23, 331.55, 3.592518]]
      .forEach(function (a) { d += a[0] * 1e-6 * s((a[1] + a[2] * k) * R); });
    var at = new Date(Math.round(((d - 2440587.5) * 86400 - 70 + 9 * 3600) / 60) * 60000).toISOString();   // 70秒＝地球の自転のずれ
    return { date: at.slice(0, 10), minute: parseHM(at.slice(11, 16)), full: full };
  }
  function moons(from, to) {                 // from〜to（両端を含む）の新月と満月
    var out = [], k = Math.floor((Date.parse(from) - Date.parse('2000-01-06')) / 86400000 / 29.530588861 * 2 - 2) / 2, m;
    for (; (m = moonAt(k)).date <= to; k += 0.5) if (m.date >= from) out.push(m);
    return out;
  }
  function moonOn(date) { var m = moons(date, date)[0]; return m ? (m.full ? 'full' : 'new') : ''; }
  var SUGO_START = '2027-01-01';
  // 今日の地図まで。新月か満月の次の日から、次の新月か満月まで。days に当日（end）は入れない
  function sugoStages(today) {
    var t = today < SUGO_START ? SUGO_START : today, from = SUGO_START;
    return moons(SUGO_START, addDays(t, 17)).reduce(function (list, m) {
      if (list.length && list[list.length - 1].end >= t) return list;
      var days = []; for (var d = from; d < m.date; d = addDays(d, 1)) days.push(d);
      list.push({ from: from, end: m.date, full: m.full, days: days }); from = addDays(m.date, 1); return list;
    }, []);
  }
  // 満月のまとめに出す「ひと月」の始まり：前の満月の次の日。はじめだけは出発の日
  function sugoMonthFrom(stages, i) { for (var j = i - 1; j >= 0; j--) if (stages[j].full) return addDays(stages[j].end, 1); return SUGO_START; }
  function sugoCount(data, from, to) {
    var n = { rp: 0, apo: 0, ap: 0, hi: 0, ne: 0, ob: 0, o2: 0, item: 0 };
    Object.keys(data.days).forEach(function (d) { if (d >= from && d <= to) Object.keys(n).forEach(function (k) { if (data.days[d][k]) n[k]++; }); });
    data.items.forEach(function (x) { if (x.done && !x.drop && x.done >= from && x.done <= to) n.item++; });
    return n;
  }
  // 何か1つでもできた日の数（ちびマスだけの日も数える）
  function sugoActive(data) {
    var on = {};
    Object.keys(data.days).forEach(function (d) { if (d >= SUGO_START && Object.keys(data.days[d]).some(function (k) { return data.days[d][k]; })) on[d] = 1; });
    data.items.forEach(function (x) { if (x.done && x.done >= SUGO_START && !x.drop) on[x.done] = 1; });
    return Object.keys(on).length;
  }

  /* ---------- カレンダーのファイル（.ics）を読む 2027-01-02 ----------
   * 日本時間だけを扱う。from〜to（両端を含む）にかかる予定を返す。読めない予定は数だけ返す（黙って捨てない） */
  function parseIcs(text, from, to) {
    var out = { items: [], past: 0, later: 0, bad: 0, once: 0 }, ev = null, skip = '';
    function plainText(s) { return s.replace(/\\([nN,;\\])/g, function (m, c) { return c === 'n' || c === 'N' ? '\n' : c; }); }
    function at(p) {                         // { day } か { ms }。読めなければ null
      var m = p && /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(p.v); if (!m) return null;
      var d = m[1] + '-' + m[2] + '-' + m[3]; if (isNaN(Date.parse(d)) || addDays(d, 0) !== d) return null;
      if (!m[4]) return { day: d };
      var tz = /TZID="?([^";:]+)/i.exec(p.p); if (!m[7] && tz && !/Tokyo|Japan/i.test(tz[1])) return null;
      var ms = Date.parse(d + 'T' + m[4] + ':' + m[5] + ':00' + (m[7] ? 'Z' : '+09:00')); return isNaN(ms) ? null : { ms: ms };
    }
    function jst(ms) { return new Date(ms + 32400000).toISOString().slice(0, 16) + ':00+09:00'; }
    function put(e, a, b) {
      var start = a.day || jst(a.ms).slice(0, 10), last = a.day ? addDays(b.day, -1) : jst(b.ms - 1).slice(0, 10), uid = (e.UID || { v: '' }).v;
      if (last < from) { out.past++; return; } if (start > to) { out.later++; return; }
      var s = a.day || jst(a.ms), m = /^(.+?)-\d{4}-?\d\d-?\d\dT?\d*/.exec(uid), url = (e.URL || { v: '' }).v, memo = plainText((e.DESCRIPTION || { v: '' }).v);
      if (/^https?:\/\//.test(url) && memo.indexOf(url) < 0) memo += (memo ? '\n' : '') + url;
      out.items.push({ key: (uid || plainText((e.SUMMARY || { v: '' }).v)) + '|' + s, series: m ? m[1] : uid, title: plainText((e.SUMMARY || { v: '' }).v).replace(/\s+/g, ' ').trim().slice(0, 200) || '（名前なし）',
        comment: memo.slice(0, 4000), location: plainText((e.LOCATION || { v: '' }).v).replace(/\s+/g, ' ').trim().slice(0, 1000), allDay: !!a.day, start: s, end: a.day ? b.day : jst(b.ms) });
    }
    function close(e) {
      var a = at(e.DTSTART), b = at(e.DTEND), r = (e.RRULE || { v: '' }).v;
      if ((e.STATUS || { v: '' }).v === 'CANCELLED') return;
      if (!a) { out.bad++; return; }
      if (a.day) { if (!b || !b.day || b.day <= a.day) b = { day: addDays(a.day, 1) }; } else if (!b || !b.ms || b.ms < a.ms + 60000) b = { ms: a.ms + 15 * 60000 };   // 終わりがない予定は15分
      if (!r) { put(e, a, b); return; }
      var every = Number((/INTERVAL=(\d+)/.exec(r) || [])[1] || 1), until = ((/UNTIL=(\d{8})/.exec(r) || [])[1] || '99991231').replace(/(....)(..)(..)/, '$1-$2-$3');
      if (!/FREQ=YEARLY/.test(r) || /COUNT=|BY/.test(r)) { out.once++; put(e, a, b); return; }   // 毎年のほかは、1回目だけ
      var first = a.day || jst(a.ms).slice(0, 10), y0 = Number(first.slice(0, 4));
      for (var y = y0; y <= Number(to.slice(0, 4)); y += every) {
        var d = y + first.slice(4); if (d > until) break; if (addDays(d, 0) !== d) continue;   // 2月29日がない年は飛ばす
        var n = Math.round((Date.parse(d) - Date.parse(first)) / 86400000); if (d < addDays(from, -366)) continue;
        put(e, a.day ? { day: d } : { ms: a.ms + n * 86400000 }, a.day ? { day: addDays(b.day, n) } : { ms: b.ms + n * 86400000 });
      }
    }
    String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n').forEach(function (l) {
      var m = /^([A-Za-z-]+)((?:;(?:"[^"]*"|[^":])*)?):([\s\S]*)$/.exec(l); if (!m) return;
      var k = m[1].toUpperCase();
      if (k === 'BEGIN') { if (m[3] === 'VEVENT') ev = {}; else if (ev) skip = m[3]; return; }
      if (k === 'END') { if (m[3] === 'VEVENT') { if (ev) close(ev); ev = null; } else if (m[3] === skip) skip = ''; return; }
      if (ev && !skip && !ev[k]) ev[k] = { p: m[2], v: m[3] };
    });
    var seen = {}; out.items = out.items.filter(function (x) { if (seen[x.key]) return false; seen[x.key] = 1; return true; })
      .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
    return out;
  }
  // 手帳にもうある予定（dup）と、ファイルの中で名前も日時も同じ2つめ（twin）をのぞき、くり返しを1行にまとめる。have：{ k, t, s } の一覧
  function importRows(items, have) {
    var keys = {}, same = {}, by = {}, rows = [], twins = {};
    have.forEach(function (h) { if (h.k) keys[h.k] = 1; same[fold(h.t) + '|' + (h.s.length === 10 ? h.s : Date.parse(h.s))] = 1; });
    items.forEach(function (x) {
      var id = x.series + '|' + x.title, r = by[id]; if (!r) { r = by[id] = { title: x.title, items: [], dup: 0, twin: 0, first: x }; rows.push(r); }
      if (keys[x.key] || same[fold(x.title) + '|' + (x.allDay ? x.start : Date.parse(x.start))]) { r.dup++; return; }
      var w = fold(x.title) + '|' + x.start + '|' + x.end; if (twins[w]) { r.twin++; return; }
      twins[w] = 1; r.items.push(x);
    });
    return rows;
  }

  return { parseIcs: parseIcs, importRows: importRows, moonAt: moonAt, moons: moons, moonOn: moonOn, SUGO_START: SUGO_START, sugoStages: sugoStages, sugoMonthFrom: sugoMonthFrom, sugoCount: sugoCount, sugoActive: sugoActive, consultDay: consultDay, consultLine: consultLine, consultText: consultText, answerLines: answerLines, monthModel: monthModel, addMonths: addMonths, fold: fold, quietSlot: quietSlot, taskLength: taskLength, dueLabel: dueLabel, autoCategory: autoCategory, mainLink: mainLink, placeLinks: placeLinks, links: links, freeText: freeText, span: span, gaps: gaps, lanes: lanes, hm: hm, parseHM: parseHM, duration: duration, addDays: addDays, dateLabel: dateLabel, local: local, now: now, weekStart: weekStart, dayModel: dayModel };
})();
