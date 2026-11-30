'use strict';
// CALM & CLEAR — browser-based alarm prototype
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const formatTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const DAY = ['日', '月', '火', '水', '木', '金', '土'];
const THEME = { green: ['Green', '標準テーマ', '#171E18'], orange: ['Orange', 'オレンジ', '#211B16'], blue: ['Sky Blue', '水色', '#151F27'] };
const SOUNDS = { soft: ['Soft chime', 'やわらかいチャイム'], bright: ['Morning bell', '明るいベル'], pulse: ['Digital pulse', '電子音'] };
const ICON = {
  alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M5 3 2 6M19 3l3 3M5 20l-2 2M19 20l2 2"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4M9 2h6M12 2v3M19 5l2 2"/>',
  stopwatch: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 2h4M12 2v3M18 5l2 2"/>',
  world: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 7h14M5 17h14"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  back: '<path d="m15 5-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>', right: '<path d="m9 6 6 6-6 6"/>',
  music: '<path d="M9 18V5l12-2v13M9 8l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ''}</svg>`;
const uid = () => globalThis.crypto?.randomUUID?.() || `alarm-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const STORE = 'calm-clear-v1';
const defaultAlarm = (time = '06:00') => ({ id: uid(), time, days: [], sound: 'soft', snooze: true, interval: 5, enabled: true, nextAt: null, snoozeAt: null });
// 次のアラームを計算する。曜日指定なしは1回限り。
function nextOccurrence(alarm, after = Date.now()) {
  const [h, m] = alarm.time.split(':').map(Number);
  for (let i = 0; i <= 7; i++) {
    const d = new Date(after);
    d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0);
    if (d.getTime() > after && (!alarm.days.length || alarm.days.includes(d.getDay()))) return d.getTime();
  }
  return null;
}
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved && Array.isArray(saved.alarms)) {
      const alarms = saved.alarms.filter(a => a && typeof a.id === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.time)).map(a => ({ ...defaultAlarm(a.time), ...a, days: Array.isArray(a.days) ? a.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [], sound: Object.hasOwn(SOUNDS, a.sound) ? a.sound : 'soft', interval: [1, 5, 10, 15].includes(a.interval) ? a.interval : 5 }));
      return { theme: Object.hasOwn(THEME, saved.theme) ? saved.theme : 'green', alarms };
    }
  } catch (error) { console.warn('保存データを読み込めませんでした', error); }
  const a = { ...defaultAlarm(), days: [1, 2, 3, 4, 5] }; a.nextAt = nextOccurrence(a);
  return { theme: 'green', alarms: [a, { ...defaultAlarm('06:30'), enabled: false }] };
}
let state = load();
let screen = 'alarm', previousScreen = 'alarm', draft = null, soundDraft = 'soft', detailsOpen = false, notice = null;
let ringing = null, pendingRings = [], audioContext = null, toneInterval = null;
let timerEnd = null, timerLeft = 5 * 60 * 1000, timerMinutes = 5;
let stopwatchStart = null, stopwatchElapsed = 0;
function persist() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { console.warn('設定を保存できませんでした', e); } }
function applyTheme(theme) {
  if (!Object.hasOwn(THEME, theme)) return;
  state.theme = theme; document.documentElement.dataset.theme = theme;
  $('meta[name="theme-color"]').content = THEME[theme][2]; persist();
}
function dayText(days) {
  if (!days.length) return '繰り返しなし';
  if (days.length === 7) return '毎日';
  if ([1, 2, 3, 4, 5].every(d => days.includes(d)) && days.length === 5) return '月〜金';
  if (days.length === 2 && days.includes(0) && days.includes(6)) return '土・日';
  return [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d)).map(d => DAY[d]).join('・');
}
function dateText(ts) {
  if (!ts) return '未設定';
  const d = new Date(ts), now = new Date(), tomorrow = new Date(); tomorrow.setDate(now.getDate() + 1);
  if (d.toDateString() === now.toDateString()) return '今日';
  if (d.toDateString() === tomorrow.toDateString()) return '明日';
  return `${d.getMonth() + 1}/${d.getDate()} (${DAY[d.getDay()]})`;
}
const nextText = (ts) => `${dateText(ts)} ${formatTime(new Date(ts))}`;
const alarmById = (id) => state.alarms.find(a => a.id === id);
function showNotice(title, subtitle = '') { notice = { title, subtitle }; renderNotice(); }
function renderNotice() {
  const n = $('#notice'); n.classList.toggle('hidden', !notice || screen !== 'alarm'); n.replaceChildren();
  if (notice && screen === 'alarm') { const strong = document.createElement('strong'); strong.textContent = `✓ ${notice.title}`; n.append(strong); if (notice.subtitle) { const sub = document.createElement('small'); sub.textContent = notice.subtitle; n.append(sub); } }
}
const tabs = [['alarm', 'アラーム'], ['timer', 'タイマー'], ['stopwatch', 'ストップウォッチ'], ['world', '世界時計']];
const primary = (label, action, ico = '') => `<button class="primary" data-action="${action}">${ico ? icon(ico) : ''}${label}</button>`;
const secondary = (label, action) => `<button class="secondary" data-action="${action}">${label}</button>`;
function go(to) { screen = to; render(); }
function render() {
  $('#app').dataset.screen = screen;
  const tab = tabs.find(([key]) => key === screen);
  $('#page-title').textContent = tab?.[1] || ({ edit: 'アラームを設定', music: 'アラーム音を選ぶ', theme: 'テーマカラー' }[screen]);
  $('#back').classList.toggle('hidden', !!tab); $('#back').innerHTML = icon('back');
  $('#settings').classList.toggle('hidden', !tab); $('#settings').innerHTML = icon('more');
  $('#nav').classList.toggle('hidden', !tab); $('#nav').innerHTML = tabs.map(([key, label]) => `<button data-tab="${key}" ${key === screen ? 'aria-current="page"' : ''}><span class="nav-icon">${icon(key)}</span>${label}</button>`).join('');
  renderNotice();
  ({ alarm: renderAlarm, edit: renderEdit, music: renderMusic, theme: renderTheme, timer: renderTimer, stopwatch: renderStopwatch, world: renderWorld })[screen]();
}
function renderAlarm() {
  const next = state.alarms.filter(a => a.enabled && a.nextAt).sort((a, b) => a.nextAt - b.nextAt)[0];
  const snoozes = state.alarms.filter(a => a.snoozeAt).sort((a, b) => a.snoozeAt - b.snoozeAt);
  const active = snoozes.map(a => `<article class="hero"><p class="label-line">${icon('alarm')} スヌーズ中</p><p class="time">${formatTime(new Date(a.snoozeAt))}</p><p class="muted" data-countdown="${a.snoozeAt}">次に鳴るまで ${Math.max(0, Math.ceil((a.snoozeAt - Date.now()) / 60000))}分</p><p class="meta">${a.time} のアラーム</p><button class="primary" data-action="stop-snooze" data-id="${a.id}">スヌーズを停止</button></article>`).join('');
  const nextCard = next ? `<article class="hero"><p class="label-line">${icon('alarm')} 次のアラーム</p><p class="time">${next.time}</p><p class="meta">${dateText(next.nextAt)}${next.days.length ? ' · ' + dayText(next.days) : ''}</p></article>` : `<article class="hero"><p class="label-line">${icon('alarm')} 次のアラーム</p><p class="time">--:--</p><p class="meta">有効なアラームがありません</p></article>`;
  const rows = state.alarms.map(a => `<article class="alarm-row ${a.enabled ? '' : 'off'}"><button class="edit" data-action="edit" data-id="${a.id}" aria-label="${a.time}のアラームを編集"><span class="time">${a.time}</span><span class="muted">${dayText(a.days)}</span></button><button class="switch" role="switch" aria-label="${a.time}のアラーム" aria-checked="${a.enabled}" data-action="toggle" data-id="${a.id}">${a.enabled ? 'ON' : 'OFF'}</button></article>`).join('');
  $('#content').innerHTML = active + (!snoozes.length ? nextCard : '') + `<section><h2 class="section-title">設定済みのアラーム</h2><div class="list">${rows || '<p class="muted">アラームを追加して始めましょう。</p>'}</div></section>`;
  $('#actions').innerHTML = primary('アラームを追加', 'add', 'plus');
}
function startEdit(id) {
  const a = alarmById(id); const future = new Date(Date.now() + 60000);
  draft = a ? { ...a, days: [...a.days] } : defaultAlarm(formatTime(future));
  detailsOpen = false; notice = null; go('edit');
}
function wheel(type, value, max, label) {
  return `<div class="wheel"><span class="muted">${label}</span><button data-action="step" data-field="${type}" data-dir="-1" aria-label="${label}を減らす">${pad((value + max) % (max + 1))}</button><input id="${type}" type="text" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" aria-label="${label}" value="${pad(value)}"><button data-action="step" data-field="${type}" data-dir="1" aria-label="${label}を増やす">${pad((value + 1) % (max + 1))}</button></div>`;
}
function renderEdit() {
  const [h, m] = draft.time.split(':').map(Number); const old = !!alarmById(draft.id);
  $('#content').innerHTML = `<section class="panel"><h2>アラーム時刻</h2><div class="wheels">${wheel('hour', h, 23, '時')}<span class="colon">:</span>${wheel('minute', m, 59, '分')}</div><p class="preview" id="next-preview">次回は ${nextText(nextOccurrence(draft))}</p></section><details class="panel details" ${detailsOpen ? 'open' : ''}><summary>${icon('settings')}<span class="grow"><strong>追加設定</strong><small>曜日・アラーム音・スヌーズ</small></span><span class="chevron">${icon('chevron')}</span></summary><div class="details-body"><div class="setting-row"><span class="grow"><strong>繰り返し</strong><small id="day-label">${dayText(draft.days)}</small></span></div><div class="days">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button data-action="day" data-day="${d}" aria-pressed="${draft.days.includes(d)}">${DAY[d]}</button>`).join('')}</div><button class="setting-row" data-action="music">${icon('music')}<span class="grow"><strong>アラーム音</strong><small>${SOUNDS[draft.sound][0]}</small></span>${icon('right')}</button><div class="setting-row"><span class="grow"><strong>スヌーズ</strong><small>${draft.snooze ? 'オン · ' + draft.interval + '分ごと' : 'オフ'}</small></span><button class="switch" role="switch" aria-label="スヌーズ" aria-checked="${draft.snooze}" data-action="snooze-toggle">${draft.snooze ? 'ON' : 'OFF'}</button></div>${draft.snooze ? `<label class="setting-row"><span class="grow">再通知間隔</span><select class="select" id="interval">${[1, 5, 10, 15].map(n => `<option value="${n}" ${n === draft.interval ? 'selected' : ''}>${n}分</option>`).join('')}</select></label>` : ''}</div></details>`;
  $('#actions').innerHTML = primary('保存して閉じる', 'save') + (old ? '<button class="danger" data-action="delete">アラームを削除</button>' : '');
  $('.details').addEventListener('toggle', e => { detailsOpen = e.currentTarget.open; });
  for (const type of ['hour', 'minute']) {
    const input = $('#' + type); input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); syncTime(false); });
    input.addEventListener('blur', () => { syncTime(true); refreshWheelLabels(); });
  }
  $('#interval')?.addEventListener('change', e => { draft.interval = Number(e.target.value); renderEdit(); });
}
function syncTime(normalize = true) {
  if (screen !== 'edit') return;
  const old = draft.time.split(':').map(Number);
  const vals = ['hour', 'minute'].map((k, i) => { const v = $('#' + k); if (!v) return old[i]; const n = v.value === '' ? old[i] : Math.min(i === 0 ? 23 : 59, Math.max(0, Number(v.value) || 0)); if (normalize) v.value = pad(n); return n; });
  draft.time = vals.map(pad).join(':'); $('#next-preview').textContent = `次回は ${nextText(nextOccurrence(draft))}`;
}
function refreshWheelLabels() { const [h, m] = draft.time.split(':').map(Number); for (const [key, val, max] of [['hour', h, 23], ['minute', m, 59]]) for (const dir of [-1, 1]) { const btn = document.querySelector(`[data-field="${key}"][data-dir="${dir}"]`); if (btn) btn.textContent = pad((val + dir + max + 1) % (max + 1)); } }
function saveAlarm() {
  syncTime(true); draft.enabled = true; draft.nextAt = nextOccurrence(draft); draft.snoozeAt = null;
  const index = state.alarms.findIndex(a => a.id === draft.id);
  if (index < 0) state.alarms.push({ ...draft }); else state.alarms[index] = { ...draft };
  persist(); showNotice('アラームを保存しました', `${nextText(draft.nextAt)} に鳴ります`); draft = null; go('alarm');
}
function renderMusic() {
  $('#content').innerHTML = `<section><h2 class="section-title">アプリ内のアラーム音</h2><div class="list">${Object.entries(SOUNDS).map(([key, [name, description]]) => `<button class="choice" data-action="sound" data-value="${key}" aria-pressed="${key === soundDraft}">${icon('music')}<span class="grow"><strong>${name}</strong><small>${description}</small></span><span class="radio-dot">${key === soundDraft ? '✓' : ''}</span></button>`).join('')}</div></section><section><h2 class="section-title">外部音楽サービス</h2><div class="choice"><span class="grow"><strong>Spotify</strong><small>連携機能は未実装です</small></span><span class="muted">未連携</span></div><p class="muted" style="margin-top:12px">プレイリスト・再生履歴の取得には認証とAPI連携が必要です。この版では内蔵音を選択できます。</p></section>`;
  $('#actions').innerHTML = secondary('試聴する', 'preview-sound') + primary('この音に設定', 'save-sound');
}
function renderTheme() {
  $('#content').innerHTML = `<div><p class="eyebrow">PERSONALIZE</p><h2 style="margin-top:8px">自分らしい色で。</h2><p class="muted" style="margin-top:8px">背景・カード・ボタンの色が一緒に切り替わります。</p></div><div class="list">${Object.entries(THEME).map(([key, [name, label]]) => `<button class="choice" data-action="theme" data-value="${key}" aria-pressed="${state.theme === key}"><span class="theme-swatch ${key}"></span><span class="grow"><strong>${name}</strong><small>${label}</small></span><span class="radio-dot">${state.theme === key ? '✓' : ''}</span></button>`).join('')}</div><article class="hero"><p class="label-line">${icon('alarm')} プレビュー</p><p class="time">06:00</p><p class="meta">明日 · 月〜金</p></article>`;
  $('#actions').innerHTML = primary('完了', 'theme-done');
}
// タイマー・ストップウォッチ・世界時計（補助機能）
function duration(ms, withHours = false) { let s = Math.max(0, Math.ceil(ms / 1000)); return withHours ? `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; }
function renderTimer() {
  $('#content').innerHTML = `<section class="panel"><h2>タイマー</h2><p id="timer-display" class="time clock-display">${duration(timerEnd ? timerEnd - Date.now() : timerLeft)}</p><label class="setting-row"><span class="grow">時間（分）</span><input class="select" id="timer-min" type="number" min="1" max="999" value="${timerMinutes}" ${timerEnd ? 'disabled' : ''} style="width:90px"></label></section>`;
  $('#actions').innerHTML = primary(timerEnd ? '一時停止' : '開始', timerEnd ? 'timer-pause' : 'timer-start') + secondary('リセット', 'timer-reset');
  $('#timer-min')?.addEventListener('change', e => { timerMinutes = Math.max(1, Math.min(999, Math.floor(Number(e.target.value) || 1))); timerLeft = timerMinutes * 60000; renderTimer(); });
}
function renderStopwatch() { $('#content').innerHTML = `<section class="panel"><h2>経過時間</h2><p id="stopwatch-display" class="time clock-display">${duration(stopwatchElapsed + (stopwatchStart ? Date.now() - stopwatchStart : 0), true)}</p></section>`; $('#actions').innerHTML = primary(stopwatchStart ? '停止' : '開始', stopwatchStart ? 'sw-stop' : 'sw-start') + secondary('リセット', 'sw-reset'); }
const cities = [['東京', 'Asia/Tokyo'], ['ニューヨーク', 'America/New_York'], ['ロンドン', 'Europe/London'], ['パリ', 'Europe/Paris'], ['シドニー', 'Australia/Sydney']];
function worldTime(zone) { return new Intl.DateTimeFormat('ja-JP', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()); }
function renderWorld() { $('#content').innerHTML = cities.map(([city, zone]) => `<article class="panel world-row"><div><h3>${city}</h3><p class="muted">${zone}</p></div><p class="time" data-zone="${zone}">${worldTime(zone)}</p></article>`).join(''); $('#actions').innerHTML = ''; }
// Web Audio API — 元の楽曲ではなく、合成した短いチャイムを鳴らす
async function enableAudio() { try { if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)(); if (audioContext.state === 'suspended') await audioContext.resume(); return audioContext.state === 'running'; } catch { return false; } }
function chime(sound = 'soft') {
  if (!audioContext || audioContext.state !== 'running') return;
  const notes = { soft: [523.25, 659.25, 783.99], bright: [783.99, 1046.5, 783.99], pulse: [660, 660, 880] }[sound] || [523.25];
  notes.forEach((f, i) => { const o = audioContext.createOscillator(), g = audioContext.createGain(), t = audioContext.currentTime + i * .24; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.15, t + .025); g.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g).connect(audioContext.destination); o.start(t); o.stop(t + .24); });
}
function ringSound(sound) { stopSound(); chime(sound); toneInterval = setInterval(() => chime(sound), 1400); }
function stopSound() { if (toneInterval !== null) clearInterval(toneInterval); toneInterval = null; }
const dialog = $('#ring-dialog');
function startRing() { if (ringing || !pendingRings.length) return; ringing = pendingRings.shift(); $('#ring-title').textContent = ringing.timer ? 'タイマー終了' : 'アラーム'; $('#ring-time').textContent = ringing.timer ? '00:00' : ringing.time; $('#ring-snooze').classList.toggle('hidden', ringing.timer || !ringing.snooze); if (!dialog.open) dialog.showModal(); ringSound(ringing.sound); }
function finishRing(snooze = false) { if (!ringing) return; const a = alarmById(ringing.id); if (snooze && a && ringing.snooze) { a.snoozeAt = Date.now() + a.interval * 60000; persist(); } stopSound(); dialog.close(); ringing = null; if (screen === 'alarm') renderAlarm(); startRing(); }
// スリープ復帰時に古いアラームが突然鳴ることを避けるため、60秒を超えたものはスキップ。
function tick() {
  const now = Date.now(); let changed = false;
  for (const a of state.alarms) {
    if (a.enabled && (!a.nextAt || !Number.isFinite(a.nextAt))) { a.nextAt = nextOccurrence(a, now); changed = true; }
    if (a.enabled && a.nextAt <= now) { const due = a.nextAt; if (now - due <= 60000) pendingRings.push({ ...a }); a.enabled = !!a.days.length; a.nextAt = a.enabled ? nextOccurrence(a, now) : null; changed = true; }
    if (a.snoozeAt && a.snoozeAt <= now) { if (now - a.snoozeAt <= 60000) pendingRings.push({ ...a }); a.snoozeAt = null; changed = true; }
  }
  if (changed) { persist(); if (screen === 'alarm') renderAlarm(); }
  if (timerEnd && now >= timerEnd) { timerEnd = null; timerLeft = 0; pendingRings.push({ timer: true, time: '00:00', sound: 'bright', snooze: false }); if (screen === 'timer') renderTimer(); }
  startRing();
  document.querySelectorAll('[data-countdown]').forEach(e => e.textContent = `次に鳴るまで ${Math.max(0, Math.ceil((Number(e.dataset.countdown) - now) / 60000))}分`);
  if (screen === 'timer' && timerEnd && $('#timer-display')) $('#timer-display').textContent = duration(timerEnd - now);
  if (screen === 'stopwatch' && stopwatchStart && $('#stopwatch-display')) $('#stopwatch-display').textContent = duration(stopwatchElapsed + now - stopwatchStart, true);
  if (screen === 'world') document.querySelectorAll('[data-zone]').forEach(e => e.textContent = worldTime(e.dataset.zone));
}
// User actions — one delegated event handler
$('#app').addEventListener('click', async e => {
  const btn = e.target.closest('button'); if (!btn) return;
  // Audible alarms need a browser user gesture to unlock audio.
  void enableAudio();
  if (btn.id === 'settings') { previousScreen = screen; go('theme'); return; }
  if (btn.id === 'back') { if (screen === 'music') go('edit'); else if (screen === 'theme') go(previousScreen); else { draft = null; go('alarm'); } return; }
  if (btn.dataset.tab) { notice = null; go(btn.dataset.tab); return; }
  const a = alarmById(btn.dataset.id), act = btn.dataset.action;
  switch (act) {
    case 'add': startEdit(); break; case 'edit': startEdit(btn.dataset.id); break;
    case 'toggle': if (a) { a.enabled = !a.enabled; a.nextAt = a.enabled ? nextOccurrence(a) : null; if (!a.enabled) a.snoozeAt = null; persist(); notice = null; render(); } break;
    case 'stop-snooze': if (a) { a.snoozeAt = null; persist(); showNotice('スヌーズを停止しました'); render(); } break;
    case 'step': { syncTime(true); const [h, m] = draft.time.split(':').map(Number), dir = Number(btn.dataset.dir); draft.time = btn.dataset.field === 'hour' ? `${pad((h + dir + 24) % 24)}:${pad(m)}` : `${pad(h)}:${pad((m + dir + 60) % 60)}`; renderEdit(); break; }
    case 'day': { syncTime(true); const d = Number(btn.dataset.day); draft.days = draft.days.includes(d) ? draft.days.filter(v => v !== d) : [...draft.days, d]; detailsOpen = true; renderEdit(); break; }
    case 'snooze-toggle': syncTime(true); draft.snooze = !draft.snooze; detailsOpen = true; renderEdit(); break;
    case 'music': syncTime(true); soundDraft = draft.sound; detailsOpen = true; go('music'); break;
    case 'sound': soundDraft = btn.dataset.value; renderMusic(); break;
    case 'preview-sound': if (await enableAudio()) chime(soundDraft); break;
    case 'save-sound': draft.sound = soundDraft; go('edit'); break;
    case 'save': saveAlarm(); break;
    case 'delete': if (confirm('このアラームを削除しますか？')) { state.alarms = state.alarms.filter(v => v.id !== draft.id); persist(); draft = null; go('alarm'); } break;
    case 'theme': applyTheme(btn.dataset.value); renderTheme(); break;
    case 'theme-done': go(previousScreen); break;
    case 'timer-start': if (timerLeft <= 0) timerLeft = timerMinutes * 60000; timerEnd = Date.now() + timerLeft; renderTimer(); break;
    case 'timer-pause': timerLeft = Math.max(0, timerEnd - Date.now()); timerEnd = null; renderTimer(); break;
    case 'timer-reset': timerEnd = null; timerLeft = timerMinutes * 60000; renderTimer(); break;
    case 'sw-start': stopwatchStart = Date.now(); renderStopwatch(); break;
    case 'sw-stop': stopwatchElapsed += Date.now() - stopwatchStart; stopwatchStart = null; renderStopwatch(); break;
    case 'sw-reset': stopwatchElapsed = 0; stopwatchStart = null; renderStopwatch(); break;
  }
});
$('#ring-stop').addEventListener('click', () => finishRing(false));
$('#ring-snooze').addEventListener('click', () => finishRing(true));
dialog.addEventListener('cancel', e => { e.preventDefault(); finishRing(false); });
applyTheme(state.theme); render(); tick(); setInterval(tick, 500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
