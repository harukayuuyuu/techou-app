// 手帳アプリ 接続確認ページ（Phase 0）
// 作成：2026-12-14　指示者：島袋悠
// このファイルは GitHub で公開される。合言葉・URL・予定の中身はここに書かない。
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- 端末への保存（使えないときはこの画面の間だけ覚える） ---------- */
  var memory = {};
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return memory[k] || null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { memory[k] = v; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { delete memory[k]; } }
  };
  var KEY_URL = 'techou.gasUrl', KEY_TOKEN = 'techou.token';

  $('url').value = store.get(KEY_URL) || '';
  $('token').value = store.get(KEY_TOKEN) || '';

  $('save').onclick = function () {
    var url = $('url').value.trim();
    if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
      say('saveMsg', 'URL の形が違います。https://script.google.com/macros/s/…/exec の形にしてください', false);
      return;
    }
    store.set(KEY_URL, url);
    store.set(KEY_TOKEN, $('token').value);
    say('saveMsg', 'この端末に保存しました', true);
  };
  $('forget').onclick = function () {
    store.del(KEY_URL); store.del(KEY_TOKEN);
    $('url').value = ''; $('token').value = '';
    say('saveMsg', '保存を消しました', true);
  };

  function say(id, text, ok) {
    var el = $(id); el.textContent = text; el.className = 'msg ' + (ok ? 'ok' : 'ng');
  }
  function show(id, obj) { $(id).textContent = typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2); }

  /* ---------- GAS を呼ぶ ---------- */
  // 試験画面では window.TECHOU_TRANSPORT（偽の GAS）が入る
  function fetchTransport(url, bodyText) {
    return fetch(url, {
      method: 'POST',
      // text/plain にすると、ブラウザの事前確認（preflight）が起きない
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: bodyText,
      redirect: 'follow',
      credentials: 'omit'
    }).then(function (res) {
      return res.text().then(function (t) {
        try { return JSON.parse(t); } catch (e) {
          return { ok: false, error: 'GAS から JSON 以外が返りました（HTTP ' + res.status + '）。デプロイの「アクセスできるユーザー」が「全員」になっているか確認してください', head: t.slice(0, 200) };
        }
      });
    });
  }

  function call(action, data, tokenOverride) {
    var url = $('url').value.trim();
    if (!window.TECHOU_TRANSPORT && !url) return Promise.resolve({ ok: false, error: 'GAS の URL を入れてください', _ms: 0 });
    var body = { token: tokenOverride != null ? tokenOverride : $('token').value, action: action };
    for (var k in data) if (Object.prototype.hasOwnProperty.call(data, k)) body[k] = data[k];
    var t0 = Date.now();
    var p = window.TECHOU_TRANSPORT ? window.TECHOU_TRANSPORT(JSON.stringify(body)) : fetchTransport(url, JSON.stringify(body));
    return Promise.resolve(p).then(function (r) {
      r._ms = Date.now() - t0; return r;
    }, function (e) {
      return { ok: false, error: '通信できませんでした：' + String((e && e.message) || e), _ms: Date.now() - t0 };
    });
  }

  function busy(btn, p) {
    btn.disabled = true;
    return p.then(function (r) { btn.disabled = false; return r; });
  }

  $('ping').onclick = function () {
    show('pingOut', '問い合わせ中…');
    busy(this, call('ping', {})).then(function (r) {
      show('pingOut', (r.ok ? '✓ つながりました' : '✗ ' + r.error) + (r._ms ? '（' + r._ms + 'ミリ秒）' : '') + '\n\n' + JSON.stringify(r, null, 2));
    });
  };
  $('pingWrong').onclick = function () {
    show('pingOut', '問い合わせ中…');
    busy(this, call('ping', {}, 'wrong-' + Math.random().toString(36).slice(2) + '-xxxxxxxx')).then(function (r) {
      show('pingOut', (r.ok ? '✗ 違う合言葉なのに通ってしまいました（要確認）' : '✓ 正しく拒否されました：' + r.error) + '\n\n' + JSON.stringify(r, null, 2));
    });
  };

  /* ---------- 予定 ---------- */
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  $('date').value = today();

  function hm(s) {
    var m = /T(\d{2}:\d{2})/.exec(s || '');
    return m ? m[1] : '終日';
  }

  function renderEvents(r, keepMsg) {
    var box = $('events'); box.textContent = '';
    if (!r.ok) { show('eventOut', '✗ ' + r.error); return; }
    if (!keepMsg) show('eventOut', '');
    function group(label, list, isTest) {
      var h = document.createElement('div'); h.className = 'evhead';
      h.textContent = label + (list ? '（' + list.length + '件）' : '：カレンダーが見つかりません');
      box.appendChild(h);
      (list || []).forEach(function (ev) {
        var row = document.createElement('div'); row.className = 'ev' + (isTest ? ' test' : '');
        var t = document.createElement('span'); t.className = 't';
        t.textContent = ev.allDay ? '終日' : hm(ev.start) + '–' + hm(ev.end);
        var n = document.createElement('span'); n.className = 'n';
        var rem = ev.reminders ? (ev.reminders.useDefault ? '通知：既定' : '通知：' + ev.reminders.minutes.join('/') + '分前') : '';
        n.textContent = ev.title + (rem ? '　［' + rem + '］' : '');
        row.appendChild(t); row.appendChild(n);
        if (isTest && ev.mark && ev.mark.app === 'techou') {
          var del = document.createElement('button'); del.className = 'danger'; del.textContent = '消す';
          del.onclick = function () {
            if (!confirm('「' + ev.title + '」を消します。よろしいですか？')) return;
            busy(del, call('deleteTestEvent', { id: ev.id })).then(function (d) {
              show('eventOut', d.ok ? '✓ 消しました' : '✗ ' + d.error);
              if (d.ok) loadEvents(true);
            });
          };
          row.appendChild(del);
        }
        box.appendChild(row);
      });
    }
    group('メインカレンダー（読むだけ）', r.main, false);
    group('テスト用カレンダー', r.test, true);
  }

  // keepMsg：作った・消した直後に読み直すときは、その知らせを消さない
  function loadEvents(keepMsg) {
    return call('listEvents', { date: $('date').value }).then(function (r) { renderEvents(r, keepMsg); });
  }
  $('list').onclick = function () { busy(this, loadEvents()); };

  $('create').onclick = function () {
    var btn = this;
    busy(btn, call('createTestEvent', {
      date: $('date').value, time: $('time').value, minutes: Number($('minutes').value), title: $('title').value
    })).then(function (r) {
      show('eventOut', r.ok ? '✓ 作りました\n\n' + JSON.stringify(r.event, null, 2) : '✗ ' + r.error);
      if (r.ok) loadEvents(true);
    });
  };

  /* ---------- 音声入力 ---------- */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var info = $('speechInfo');
  function li(box, text) { var e = document.createElement('li'); e.textContent = text; box.appendChild(e); return e; }

  li(info, '音声認識：' + (SR ? 'このブラウザで使えます' : '使えません（Chrome で開いてください）'));
  if (SR && typeof SR.available === 'function') {
    var item = li(info, '端末の中だけで文字にする方式：確認中…');
    Promise.resolve(SR.available({ langs: ['ja-JP'], processLocally: true })).then(function (s) {
      var words = { available: '使えます', downloadable: '日本語データをダウンロードすれば使えます', downloading: 'ダウンロード中', unavailable: '使えません' };
      item.textContent = '端末の中だけで文字にする方式：' + (words[s] || String(s));
    }, function (e) {
      item.textContent = '端末の中だけで文字にする方式：確認できませんでした（' + ((e && e.message) || e) + '）';
    });
  } else if (SR) {
    li(info, '端末の中だけで文字にする方式：このブラウザには確認する仕組みがありません（音声は Google のサーバーへ送られます）');
  }

  var ERR = {
    'not-allowed': 'マイクの使用が許可されていません（アドレスバーの鍵マークから許可してください）',
    'service-not-allowed': '音声認識サービスが使えません',
    'no-speech': '声が聞き取れませんでした',
    'audio-capture': 'マイクが見つかりません',
    'network': '音声認識サーバーに接続できませんでした',
    'aborted': '中断しました',
    'language-not-supported': '日本語に対応していません',
    'processing-unavailable': '端末の中だけでは文字にできません（チェックを外して試してください）'
  };

  var rec = null, finalText = '';
  if (!SR) $('mic').disabled = true;

  $('mic').onclick = function () {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'ja-JP';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    if ($('local').checked) rec.processLocally = true;
    finalText = '';
    $('heard').textContent = '';
    show('micOut', '');
    var t0 = Date.now();

    rec.onstart = function () {
      $('mic').classList.add('on'); $('mic').textContent = '■ 止める';
      say('micState', '● 録音中です。話し終わると自動で止まります', true);
    };
    rec.onresult = function (ev) {
      var interim = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript;
        else interim += ev.results[i][0].transcript;
      }
      var h = $('heard'); h.textContent = finalText;
      if (interim) { var s = document.createElement('span'); s.className = 'interim'; s.textContent = interim; h.appendChild(s); }
    };
    rec.onerror = function (ev) {
      say('micState', '✗ ' + (ERR[ev.error] || ev.error) + (ev.message ? '：' + ev.message : ''), false);
    };
    rec.onend = function () {
      $('mic').classList.remove('on'); $('mic').textContent = '🎤 話す';
      if ($('micState').className.indexOf('ng') < 0) say('micState', finalText ? '✓ 文字になりました' : '止まりました', !!finalText);
      show('micOut', '文字になった内容：' + (finalText || '（なし）') + '\nかかった時間：' + ((Date.now() - t0) / 1000).toFixed(1) + '秒' +
        '\n端末の中だけ：' + ($('local').checked ? 'オン' : 'オフ'));
      rec = null;
    };
    try { rec.start(); } catch (e) { say('micState', '✗ 開始できませんでした：' + e.message, false); rec = null; }
  };

  /* ---------- 端末の情報 ---------- */
  var env = $('envInfo');
  li(env, '安全な接続（https）：' + (window.isSecureContext ? 'はい' : 'いいえ（マイクが使えない可能性）'));
  li(env, 'ホーム画面から開いている：' + (window.matchMedia && matchMedia('(display-mode: standalone)').matches ? 'はい' : 'いいえ'));
  li(env, 'ブラウザ：' + navigator.userAgent);
})();
