import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);

function storage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: k => m.has(k) ? m.get(k) : null,
           setItem: (k, v) => m.set(k, String(v)),
           removeItem: k => m.delete(k), _m: m };
}
function makeEl(id = '') {
  const e = { id, style: {}, dataset: {}, classList: { add(){}, remove(){}, toggle(){} },
    textContent: '', innerHTML: '', hidden: false, disabled: false, value: '', files: [],
    handlers: {}, attrs: {}, focused: false,
    addEventListener(t, fn) { (e.handlers[t] ||= []).push(fn); },
    removeEventListener() {},
    setAttribute(k, v) { e.attrs[k] = String(v); },
    getAttribute(k) { return k in e.attrs ? e.attrs[k] : null; },
    hasAttribute(k) { return k in e.attrs; },
    querySelector(sel) {
      const m = sel.match(/\[data-focus-key="([^"]+)"\]/);
      if (m && e.innerHTML.includes(`data-focus-key="${m[1]}"`)) {
        const found = makeEl(); found.attrs['data-focus-key'] = m[1]; found.focus = () => { found.focused = true; e._focused = found; }; return found;
      }
      return makeEl();
    },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() { e.focused = true; },
    click() {}, appendChild() {}, removeChild() {}, select() {} };
  return e;
}
function loadApp(opts = {}) {
  const local = opts.local || storage(opts.seed);
  const session = storage();
  const els = {};
  const document = { body: makeEl('body'), documentElement: makeEl('html'), title: '', activeElement: null,
    getElementById: id => els[id] ||= makeEl(id),
    querySelector: () => makeEl(), querySelectorAll: () => [],
    createElement: () => makeEl(), createTextNode: t => ({nodeValue:t}), createTreeWalker: () => ({ nextNode: () => false, currentNode: null }),
    addEventListener() {}, execCommand: () => true };
  const confirms = [...(opts.confirms || [])];
  const cacheStore = new Map();
  const caches = { open: async () => ({ match: async u => cacheStore.get(String(u)) || null,
      put: async (u, r) => cacheStore.set(String(u), r), addAll: async () => {} }),
    match: async u => cacheStore.get(String(u)) || null, keys: async () => [] };
  const fetchImpl = opts.fetch || (async url => {
    const u = String(url);
    if (u.startsWith('data:')) return { ok: true, blob: async () => new Blob([Buffer.from(u.split(',')[1] || '', 'base64')]) };
    const rel = u.replace(/^\.\//, '').split('?')[0];
    const file = path.join(root, rel);
    if (fs.existsSync(file)) return { ok: true, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')),
      text: async () => fs.readFileSync(file, 'utf8') };
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  });
  const window = { document, localStorage: local, sessionStorage: session,
    location: { href: 'https://kalamna-app.pages.dev/', origin: 'https://kalamna-app.pages.dev' },
    history: { state: null, replaceState() {}, pushState() {} },
    navigator: { userAgent: 'node', standalone: false },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    setInterval: () => 0, scrollTo() {}, open: () => null,
    confirm: () => confirms.length ? confirms.shift() : true, prompt: () => null,
    speechSynthesis: { getVoices: () => [], addEventListener() {}, removeEventListener() {}, cancel() {}, speak() {} },
    Audio: class { play() { return Promise.resolve(); } pause() {} },
    URL, Blob, Response, fetch: fetchImpl, caches,
    Notification: { permission: 'default' },
    MutationObserver: class { observe() {} disconnect() {} },
    SpeechSynthesisUtterance: class {} };
  window.window = window; window.self = window;
  const ctx = vm.createContext({ ...window, window, document, localStorage: local,
    sessionStorage: session, navigator: window.navigator, location: window.location,
    history: window.history, console, URL, Blob, Response, setTimeout, clearTimeout,
    setInterval: () => 0, fetch: fetchImpl, caches,
    MutationObserver: window.MutationObserver,
    SpeechSynthesisUtterance: window.SpeechSynthesisUtterance, Audio: window.Audio,
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 } });
  scripts.forEach((s, i) => vm.runInContext(s, ctx, { filename: 'script' + i }));
  const run = code => vm.runInContext(code, ctx);
  const app = els.app;
  const dispatch = (type, target) => (app.handlers[type] || []).forEach(fn => fn({ target }));
  const click = map => dispatch('click', { closest: sel => sel in map ? map[sel] : null });
  const btn = attrs => { const b = makeEl(); Object.assign(b.attrs, attrs); return b; };
  return { ctx, run, local, els, app, document, dispatch, click, btn, cacheStore };
}
const tick = () => new Promise(r => setTimeout(r, 20));

test('data: tracks, cards, quizzes and offline audio packs are complete', () => {
  const { run } = loadApp();
  const tracks = run('TRACKS.map(t=>({id:t.id,lessons:t.lessons.length,cards:t.lessons.reduce((n,l)=>n+l.vocab.length+l.phrases.length,0),quiz:t.lessons.reduce((n,l)=>n+l.quiz.length,0)}))');
  assert.deepEqual(JSON.parse(JSON.stringify(tracks)), [
    { id: 'es', lessons: 11, cards: 110, quiz: 55 },
    { id: 'so', lessons: 13, cards: 130, quiz: 65 }]);
  const sizes = run('AUDIO_SIZES');
  assert.equal(Object.keys(sizes).length, 240);
  for (const track of ['es', 'so']) {
    const packs = fs.readdirSync(path.join(root, 'audio')).filter(f => f.startsWith(track + '-'));
    let count = 0;
    for (const f of packs) {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'audio', f), 'utf8'));
      for (const [key, data] of Object.entries(pkg)) {
        count++;
        const bytes = Buffer.from(String(data).split(',')[1], 'base64').length;
        assert.equal(bytes, sizes[key], key);
        assert.ok(bytes > 1000, key);
      }
    }
    assert.equal(count, track === 'es' ? 110 : 130);
  }
});

test('progress survives save and reload', () => {
  const a = loadApp();
  a.run('completeLesson("es","es-1",4,5); progress.known["es:es-1-1"]=true; saveProgress();');
  const b = loadApp({ local: a.local });
  assert.equal(b.run('progress.lessons["es:es-1"].score'), 4);
  assert.equal(b.run('progress.known["es:es-1-1"]'), true);
});

test('valid import merges without losing existing progress', async () => {
  const seedProgress = { lessons: { 'es:es-1': { score: 5, total: 5 } }, known: { 'es:es-1-1': true },
    activities: {}, srs: {}, daily: {}, dailyProgress: {}, writing: { es: { attempts: 2, correct: 1 } } };
  const a = loadApp({ seed: { 'lang-progress-v2': JSON.stringify(seedProgress) }, confirms: [false, true] });
  const incoming = { app: 'spanish-somali-app', version: 3, settings: { uiLang: 'en' },
    progress: { lessons: { 'so:so-1': { score: 3, total: 5 } }, known: { 'so:so-1-1': true },
      activities: {}, srs: {}, daily: {}, dailyProgress: {}, writing: { es: { attempts: 9, correct: 7 } } } };
  const target = { hasAttribute: n => n === 'data-import-progress',
    files: [{ text: async () => JSON.stringify(incoming) }], value: 'x' };
  a.dispatch('change', target);
  await tick();
  assert.equal(a.run('progress.lessons["es:es-1"].score'), 5);
  assert.equal(a.run('progress.lessons["so:so-1"].score'), 3);
  assert.equal(a.run('Object.keys(progress.known).length'), 2);
  assert.equal(a.run('progress.writing.es.attempts'), 9);
});

test('invalid import is rejected and progress is unchanged', async () => {
  const seedProgress = { lessons: { 'es:es-1': { score: 5, total: 5 } }, known: {}, activities: {} };
  const a = loadApp({ seed: { 'lang-progress-v2': JSON.stringify(seedProgress) } });
  const bad = { app: 'spanish-somali-app', version: 3,
    progress: { lessons: { 'es:nope': { score: 1, total: 1 } }, known: {} } };
  a.dispatch('change', { hasAttribute: n => n === 'data-import-progress',
    files: [{ text: async () => JSON.stringify(bad) }], value: 'x' });
  await tick();
  assert.equal(a.run('progress.lessons["es:es-1"].score'), 5);
  assert.equal(a.run('Object.keys(progress.lessons).length'), 1);
});

test('SRS grading sets due dates from the 1/3/7/14/30 ladder', () => {
  const a = loadApp();
  const dueIn = days => { const d = new Date(); d.setDate(d.getDate() + days);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  a.run('view={name:"extra",track:"es",mode:"srs"}; initExtra("es","srs");');
  const firstId = a.run('extraState.srsQueue[0].card.id');
  a.click({ '[data-extra-srs-grade]': a.btn({ 'data-extra-srs-grade': '1' }) });
  assert.equal(a.run(`progress.srs["es:${firstId}"].due`), dueIn(1));
  assert.equal(a.run(`progress.srs["es:${firstId}"].box`), 1);
  a.run(`progress.srs["es:${firstId}"]={box:4,due:"2000-01-01"}; extraState.srsQueue=[{card:{id:"${firstId}"},lesson:{titleAr:"x"}}]; extraState.srsIdx=0;`);
  a.click({ '[data-extra-srs-grade]': a.btn({ 'data-extra-srs-grade': '1' }) });
  assert.equal(a.run(`progress.srs["es:${firstId}"].due`), dueIn(30));
  a.run(`extraState.srsQueue=[{card:{id:"${firstId}"},lesson:{titleAr:"x"}}]; extraState.srsIdx=0;`);
  a.click({ '[data-extra-srs-grade]': a.btn({ 'data-extra-srs-grade': '0' }) });
  assert.equal(a.run(`progress.srs["es:${firstId}"].box`), 0);
  assert.equal(a.run(`progress.srs["es:${firstId}"].due`), dueIn(1));
});

test('daily challenge items are five unique deterministic cards', () => {
  const a = loadApp();
  const ids1 = a.run('dailyItems(trackById("so")).map(x=>x.card.id)');
  const ids2 = a.run('dailyItems(trackById("so")).map(x=>x.card.id)');
  assert.equal(ids1.length, 5);
  assert.equal(new Set(ids1).size, 5);
  assert.deepEqual([...ids1], [...ids2]);
});

test('offline audio resolves from packs and caches extracted mp3', async () => {
  const a = loadApp();
  const data = await a.run('resolveAudioData("so",1)');
  assert.match(String(data), /^data:audio/);
  assert.equal(await a.run('cacheAudio("so",1)'), true);
  assert.ok([...a.cacheStore.keys()].some(k => k.includes('/audio-cache/so-001.mp3')));
  assert.match(sw, /audio-cache/);
  const vIndex = html.match(/es-so-app-v\d+/)[0];
  assert.ok(sw.includes(vIndex), 'sw cache version matches index');
});

test('language switch persists and swaps content/pronunciation', () => {
  const a = loadApp();
  assert.equal(a.run('UI_LANG'), 'ar');
  a.run('setUILang("en")');
  assert.equal(a.run('UI_LANG'), 'en');
  assert.equal(a.document.documentElement.lang, 'en');
  assert.equal(a.document.documentElement.dir, 'ltr');
  assert.equal(a.run('TRACKS[0].nameAr'), 'Spanish');
  assert.equal(a.run('TRACKS[0].lessons[0].vocab[0].pron'), 'oh-lah');
  assert.match(a.run('TRACKS[1].lessons[0].vocab[0].pron'), /^[a-z'-]+$/);
  const b = loadApp({ local: a.local });
  assert.equal(b.run('UI_LANG'), 'en');
  b.run('setUILang("ar")');
  assert.equal(b.run('TRACKS[0].nameAr'), 'الإسبانية');
  assert.equal(b.document.documentElement.dir, 'rtl');
});

test('daily challenge is a retrieval test: wrong counts as attempt, not mastery', () => {
  const a = loadApp();
  a.run('view={name:"extra",track:"so",mode:"daily"}; initExtra("so","daily"); render(false);');
  assert.match(a.app.innerHTML, /data-extra-daily-answer/);
  assert.doesNotMatch(a.app.innerHTML, /data-extra-daily-check/);
  const item = a.run('dailyItems(trackById("so"))[0]');
  const opts = a.run(`dailyOptionsFor(trackById("so"), dailyItems(trackById("so"))[0])`);
  assert.equal(opts.length, 3);
  assert.ok(opts.includes(item.card.meaning));
  const wrongIdx = opts.findIndex(o => o !== item.card.meaning);
  a.click({ '[data-extra-daily-answer]': a.btn({ 'data-extra-daily-answer': `${item.card.id}:${wrongIdx}` }) });
  assert.ok(a.run(`progress.dailyProgress[todayKey()+":so"].includes("${item.card.id}")`));
  assert.equal(a.run(`!!progress.known["so:${item.card.id}"]`), false);
  assert.equal(a.run(`!!progress.srs["so:${item.card.id}"]`), false);
  // locked: answering again does not duplicate
  a.click({ '[data-extra-daily-answer]': a.btn({ 'data-extra-daily-answer': `${item.card.id}:0` }) });
  assert.equal(a.run(`progress.dailyProgress[todayKey()+":so"].length`), 1);
  // finish remaining four, then completion requires all five
  const rest = a.run('dailyItems(trackById("so")).slice(1).map(x=>x.card.id)');
  for (const id of rest) a.click({ '[data-extra-daily-answer]': a.btn({ 'data-extra-daily-answer': `${id}:0` }) });
  a.click({ '[data-extra-daily-done]': a.btn({ 'data-extra-daily-done': '1' }) });
  assert.equal(a.run('progress.daily[todayKey()+":so"]'), true);
});

test('writing stats are not double-counted and reveal is not a correct recall', () => {
  const a = loadApp();
  a.run('view={name:"extra",track:"es",mode:"writing"}; initExtra("es","writing"); render(false);');
  const target = a.run('extraState.writePool[0].target');
  a.els['extra-write-input'] = a.btn({}); a.els['extra-write-input'].value = target;
  // render() recreates input lookup via getElementById stub; set value after
  a.run('document.getElementById("extra-write-input").value = extraState.writePool[0].target;');
  a.click({ '[data-extra-write-check]': a.btn({ 'data-extra-write-check': '1' }) });
  a.run('document.getElementById("extra-write-input").value = extraState.writePool[0].target;');
  a.click({ '[data-extra-write-check]': a.btn({ 'data-extra-write-check': '1' }) });
  assert.equal(a.run('progress.writing.es.attempts'), 1);
  assert.equal(a.run('progress.writing.es.correct'), 1);
  // next item: reveal first, then check must not count
  a.click({ '[data-extra-write-next]': a.btn({ 'data-extra-write-next': '1' }) });
  a.click({ '[data-extra-write-show]': a.btn({ 'data-extra-write-show': '1' }) });
  a.run('document.getElementById("extra-write-input").value = extraState.writePool[extraState.writeIdx].target;');
  a.click({ '[data-extra-write-check]': a.btn({ 'data-extra-write-check': '1' }) });
  assert.equal(a.run('progress.writing.es.attempts'), 1);
  assert.equal(a.run('progress.writing.es.correct'), 1);
});

test('render preserves focus by stable key and controls are labelled', () => {
  const a = loadApp();
  a.run('view={name:"extra",track:"so",mode:"daily"}; initExtra("so","daily"); render(false);');
  const key = a.app.innerHTML.match(/data-focus-key="([^"]+)"/)[1];
  const active = a.btn({ 'data-focus-key': key });
  a.document.activeElement = active;
  a.run('render(false)');
  assert.equal(a.app._focused?.attrs['data-focus-key'], key);
  a.run('view={name:"extra",track:"es",mode:"srs"}; initExtra("es","srs"); render(false);');
  assert.match(a.app.innerHTML, /mic-btn[^>]*aria-label=/);
  a.run('view={name:"home"}; render(false);');
  assert.match(a.app.innerHTML, /id="reminder-time" aria-label=/);
  assert.match(a.app.innerHTML, /غير مراجع من ناطق أصلي/);
});

test('update notice: shows with button, dismiss hides notice only, no repeat same session/version', () => {
  const a = loadApp();
  a.run('showUpdateButton("es-so-app-v99")');
  assert.equal(a.els['update-notice'].hidden, false);
  assert.equal(a.els['update-app-btn'].hidden, false);
  assert.equal(a.els['install-app-btn'].hidden, true);
  assert.match(a.els['update-notice-text'].textContent, /تحديث جديد/);
  // dismiss
  a.els['update-notice-close'].handlers.click.forEach(fn => fn());
  assert.equal(a.els['update-notice'].hidden, true);
  assert.equal(a.els['update-app-btn'].hidden, false);
  // same version again in same session: notice stays dismissed, button remains
  a.run('showUpdateButton("es-so-app-v99")');
  assert.equal(a.els['update-notice'].hidden, true);
  assert.equal(a.els['update-app-btn'].hidden, false);
  // newer version: notice returns, in English after language switch
  a.run('setUILang("en"); showUpdateButton("es-so-app-v100")');
  assert.equal(a.els['update-notice'].hidden, false);
  assert.match(a.els['update-notice-text'].textContent, /update is available/i);
  assert.equal(a.els['update-notice-now'].textContent, 'Update now');
  // after update completes / no update: both hide, install returns
  a.run('hideUpdateButton()');
  assert.equal(a.els['update-notice'].hidden, true);
  assert.equal(a.els['update-app-btn'].hidden, true);
  assert.equal(a.els['install-app-btn'].hidden, false);
  // update-now triggers the update button
  let clicked = false;
  a.els['update-app-btn'].click = () => { clicked = true; };
  a.els['update-notice-now'].handlers.click.forEach(fn => fn());
  assert.equal(clicked, true);
});

test('share link, honest audio notes and update-check caching', () => {
  assert.doesNotMatch(html, /ahmedshafik5050\.github\.io\/spanish-somali-app/);
  assert.match(html, /https:\/\/kalamna-app\.pages\.dev\//);
  // Date.now cache-buster only on the explicit update click (network
  // bypass, never stored); the periodic check stays a plain sw.js fetch.
  assert.match(html, /fetch\('\.\/sw\.js', \{ cache: 'no-store' \}\)/);
  assert.match(sw, /update-check/);
  const a = loadApp();
  assert.match(a.run('TRACKS[0].audioNote'), /غير موثقين/);
  assert.match(a.run('TRACKS[1].audioNote'), /CC-BY-NC 4\.0/);
  assert.match(a.run('TRACKS[1].audioNote'), /غير مراجع من ناطق أصلي/);
  const sources = fs.readFileSync(path.join(root, 'AUDIO-SOURCES.md'), 'utf8');
  assert.match(sources, /so-071/);
  assert.match(sources, /AI-generated/);
  assert.match(sources, /not recorded/i);
});

test('boot cannot hang on splash: i18n changed-only, fonts non-blocking, SW cache-first', () => {
  // Root cause of splash freeze: unconditional nodeValue writes queue
  // characterData mutations that re-trigger the i18n observer forever.
  assert.match(html, /if \(v !== n\.nodeValue\) n\.nodeValue = v;/);
  assert.doesNotMatch(html, /nodes\.forEach\(function \(n\) \{ n\.nodeValue = translateUIText/);
  // Google Fonts must not be render-blocking.
  assert.match(html, /rel="stylesheet" media="print" onload="this\.media='all'"/);
  // SW: cross-origin bypassed, navigation cache-first, update check network.
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return;/);
  assert.match(sw, /caches\.match\(event\.request, \{ ignoreSearch: true \}\)\.then\(\(hit\)/);
  assert.match(sw, /return hit \|\| network;/);
  assert.match(sw, /endsWith\('\/sw\.js'\)/);
  // Boot placeholder + recovery that preserves progress/audio.
  assert.match(html, /id="boot-placeholder"/);
  assert.match(html, /boot-recover/);
  assert.doesNotMatch(html, /caches\.delete\(k\)[^\n]*audio/);
  // Clean boot and boot with prior progress/settings both render home.
  const clean = loadApp();
  assert.match(clean.app.innerHTML, /كلامنا|Kalamna/);
  const prior = loadApp({ seed: {
    'lang-progress-v2': JSON.stringify({ lessons: { 'es-1': { done: true } }, known: {}, activities: {} }),
    'lang-settings-v1': JSON.stringify({ uiLang: 'en' }) } });
  assert.match(prior.app.innerHTML, /Spanish|Somali|Kalamna/);
  assert.equal(prior.run('progress.lessons["es-1"].done'), true);
});

test('start-lessons section is first in each track, all lessons in order, before topic quiz', () => {
  const a = loadApp();
  for (const [id, count, first] of [['es', 11, 'es-1'], ['so', 13, 'so-1']]) {
    const out = a.run(`trackHTML(trackById("${id}"))`);
    const sectionAt = out.indexOf('📚 ابدأ الدروس');
    const quizAt = out.indexOf('📝 اختبار المواضيع');
    assert.ok(sectionAt > -1 && quizAt > sectionAt, id + ' section before topic quiz');
    const ids = [...out.matchAll(/data-open-lesson="([^"]+)"/g)].map(m => m[1]);
    assert.equal(ids.length, count, id + ' lesson count');
    assert.equal(ids[0], first, id + ' starts with greetings lesson');
    assert.deepEqual(ids, [...ids].sort((x, y) => Number(x.split('-')[1]) - Number(y.split('-')[1])));
    assert.equal(new Set(ids).size, count);
    // Card matches the topic-quiz card exactly: title, short description,
    // then one wide btn-main «اختار الدرس»; lessons hidden until pressed.
    assert.match(out, new RegExp(
      '<section class="card lessons-card"[^>]*>' +
      '<h3 style="margin:0;font-size:18px;font-weight:800">📚 ابدأ الدروس</h3>' +
      '<p style="margin:4px 0 0;font-size:14px;line-height:1\\.9;color:var\\(--dim\\)">[^<]+</p>' +
      '<button type="button" class="btn-main" data-toggle-lessons="' + id + '"[^>]*' +
      'aria-expanded="false" aria-controls="lessons-panel-' + id + '"[^>]*' +
      'style="margin-top:12px;background:var\\(--' + id + '\\)">اختار الدرس</button>' +
      '<div class="lessons-panel" id="lessons-panel-' + id + '" hidden>' +
      '<ol class="lesson-list">'));
    // Pressing the button reveals the same ordered lessons in the card.
    a.run(`lessonsOpen["${id}"] = true`);
    const shown = a.run(`trackHTML(trackById("${id}"))`);
    assert.match(shown, new RegExp('aria-expanded="true"[^>]*>إخفاء الدروس</button>' +
      '<div class="lessons-panel" id="lessons-panel-' + id + '"><ol class="lesson-list">'));
    assert.deepEqual([...shown.matchAll(/data-open-lesson="([^"]+)"/g)].map(m => m[1]), ids);
    a.run(`lessonsOpen["${id}"] = false`);
    assert.equal([...out.matchAll(/class="lesson-row"/g)].length, count, id + ' lesson rows in one card');
    const cardStart = out.indexOf('class="card lessons-card"');
    const cardEnd = out.indexOf('</section>', cardStart);
    assert.ok(cardStart > -1 && cardEnd > sectionAt && cardEnd < quizAt, id + ' lessons card closes before topic quiz');
    assert.ok(ids.every(lessonId => {
      const at = out.indexOf(`data-open-lesson="${lessonId}"`);
      return at > cardStart && at < cardEnd;
    }), id + ' every lesson inside the lessons card');
  }
  assert.match(html, /\.lesson-btn \{[^}]*background: transparent; border: 0;/s);
  assert.doesNotMatch(html, /\.lesson-btn \{[^}]*box-shadow: 0 1px 3px/s);
  assert.match(html, /\.lessons-panel\[hidden\] \{ display: none; \}/);
  // Real click path: hidden by default, shown on press, hidden again.
  const b = loadApp();
  b.run('view = { name: "track", track: "es" }; render(false)');
  assert.match(b.app.innerHTML, /id="lessons-panel-es" hidden/);
  b.click({ '[data-toggle-lessons]': b.btn({ 'data-toggle-lessons': 'es' }) });
  assert.doesNotMatch(b.app.innerHTML, /id="lessons-panel-es" hidden/);
  assert.match(b.app.innerHTML, /إخفاء الدروس/);
  assert.match(b.app.innerHTML, /data-open-lesson="es-1"/);
  b.click({ '[data-toggle-lessons]': b.btn({ 'data-toggle-lessons': 'es' }) });
  assert.match(b.app.innerHTML, /id="lessons-panel-es" hidden/);
  // English UI strings for the new section
  assert.match(html, /"📚 ابدأ الدروس": "📚 Start the lessons"/);
  assert.match(html, /"اختار الدرس": "Choose a lesson"/);
  assert.match(html, /"إخفاء الدروس": "Hide lessons"/);
  assert.match(html, /Choose a lesson from \$1 lessons/);
  assert.match(html, /Start \$1 lessons/);
  assert.match(html, /All \$1 lessons in order/);
});

test('update loop regression: new SW installs fresh shell, never poisoned by old cache', async () => {
  // Versions in page and worker must agree, or the button shows forever.
  const pageVer = html.match(/APP_SW_CACHE = '(es-so-app-v\d+)'/)[1];
  const swVer = sw.match(/APP_CACHE = '(es-so-app-v\d+)'/)[1];
  assert.equal(pageVer, swVer);
  // Install must bypass old cache-first handler + HTTP cache.
  assert.doesNotMatch(sw, /cache\.add\(/);
  assert.match(sw, /update-check=' \+ APP_CACHE/);
  assert.match(sw, /cache: 'no-store'/);
  // Update click fetches fresh shell with the bypass marker and writes it
  // into app-shell caches only (audio/settings/progress untouched).
  assert.match(html, /index\.html\?update-check=' \+ Date\.now\(\)/);
  assert.match(html, /k\.indexOf\('es-so-app-'\) === 0/);
  // Cloudflare: shell and worker always revalidate.
  const headers = fs.readFileSync(path.join(root, '_headers'), 'utf8');
  assert.match(headers, /\/sw\.js\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\/index\.html\n {2}Cache-Control: no-cache/);

  // Functional: run sw.js install with a poisoned old cache. The network
  // serves the fresh shell only to update-check requests; plain requests
  // get the stale page (what the old cache-first handler returned).
  const stores = new Map([['es-so-app-v18', new Map([
    ['./index.html', 'OLD-PAGE'], ['./', 'OLD-PAGE']])],
    ['es-so-audio-v1', new Map([['a', 'audio']])]]);
  const cachesMock = {
    open: async name => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return { put: async (u, r) => m.set(String(u), await r.text()),
               match: async u => m.get(String(u)),
               keys: async () => [...m.keys()].map(url => ({ url })),
               delete: async u => m.delete(String(u)) };
    },
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
    match: async () => undefined
  };
  const handlers = {};
  const selfMock = { addEventListener: (t, fn) => { handlers[t] = fn; },
    skipWaiting: async () => {}, clients: { claim: async () => {} },
    registration: { scope: 'https://kalamna-app.pages.dev/' },
    location: { origin: 'https://kalamna-app.pages.dev' } };
  const fetchMock = async (url, opts) => {
    const u = String(url);
    const fresh = u.includes('update-check=') && opts && opts.cache === 'no-store';
    return { ok: true, text: async () => fresh ? 'FRESH-' + u.split('?')[0] : 'OLD-PAGE',
             clone() { return this; } };
  };
  const ctx = vm.createContext({ self: selfMock, caches: cachesMock, fetch: fetchMock,
    URL, Response, console, setTimeout });
  vm.runInContext(sw, ctx);
  let installDone;
  handlers.install({ waitUntil: p => { installDone = p; } });
  await installDone;
  const newCache = stores.get(swVer);
  assert.ok(newCache, 'new cache created');
  assert.equal(newCache.get('./index.html'), 'FRESH-./index.html');
  assert.equal(newCache.get('./'), 'FRESH-./');
  // Activate: old app cache removed, audio cache preserved.
  let activateDone;
  handlers.activate({ waitUntil: p => { activateDone = p; } });
  await activateDone;
  assert.equal(stores.has('es-so-app-v18'), false);
  assert.equal(stores.get('es-so-audio-v1').get('a'), 'audio');
});
