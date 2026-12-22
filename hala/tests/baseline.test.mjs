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
    { id: 'es', lessons: 41, cards: 410, quiz: 205 }]);
  const sizes = run('AUDIO_SIZES');
  assert.equal(Object.keys(sizes).length, 410);
  for (const track of ['es']) {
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
    assert.equal(count, 410);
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
  const a = loadApp({ seed: { 'hala-progress-v1': JSON.stringify(seedProgress) }, confirms: [false, true] });
  const incoming = { app: 'hala-espani-app', version: 3, settings: { uiLang: 'en' },
    progress: { lessons: { 'es:es-2': { score: 3, total: 5 } }, known: { 'es:es-2-1': true },
      activities: {}, srs: {}, daily: {}, dailyProgress: {}, writing: { es: { attempts: 9, correct: 7 } } } };
  const target = { hasAttribute: n => n === 'data-import-progress',
    files: [{ text: async () => JSON.stringify(incoming) }], value: 'x' };
  a.dispatch('change', target);
  await tick();
  assert.equal(a.run('progress.lessons["es:es-1"].score'), 5);
  assert.equal(a.run('progress.lessons["es:es-2"].score'), 3);
  assert.equal(a.run('Object.keys(progress.known).length'), 2);
  assert.equal(a.run('progress.writing.es.attempts'), 9);
});

test('invalid import is rejected and progress is unchanged', async () => {
  const seedProgress = { lessons: { 'es:es-1': { score: 5, total: 5 } }, known: {}, activities: {} };
  const a = loadApp({ seed: { 'hala-progress-v1': JSON.stringify(seedProgress) } });
  const bad = { app: 'hala-espani-app', version: 3,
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
  const ids1 = a.run('dailyItems(trackById("es")).map(x=>x.card.id)');
  const ids2 = a.run('dailyItems(trackById("es")).map(x=>x.card.id)');
  assert.equal(ids1.length, 5);
  assert.equal(new Set(ids1).size, 5);
  assert.deepEqual([...ids1], [...ids2]);
});

test('offline audio resolves from packs and caches extracted mp3', async () => {
  const a = loadApp();
  const data = await a.run('resolveAudioData("es",1)');
  assert.match(String(data), /^data:audio/);
  assert.equal(await a.run('cacheAudio("es",1)'), true);
  assert.ok([...a.cacheStore.keys()].some(k => k.includes('/audio-cache/es-001.mp3')));
  assert.match(sw, /audio-cache/);
  const vIndex = html.match(/hala-app-v\d+/)[0];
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
  
  const b = loadApp({ local: a.local });
  assert.equal(b.run('UI_LANG'), 'en');
  b.run('setUILang("ar")');
  assert.equal(b.run('TRACKS[0].nameAr'), 'الإسبانية');
  assert.equal(b.document.documentElement.dir, 'rtl');
});

test('daily challenge is a retrieval test: wrong counts as attempt, not mastery', () => {
  const a = loadApp();
  a.run('view={name:"extra",track:"es",mode:"daily"}; initExtra("es","daily"); render(false);');
  assert.match(a.app.innerHTML, /data-extra-daily-answer/);
  assert.doesNotMatch(a.app.innerHTML, /data-extra-daily-check/);
  const item = a.run('dailyItems(trackById("es"))[0]');
  const opts = a.run(`dailyOptionsFor(trackById("es"), dailyItems(trackById("es"))[0])`);
  assert.equal(opts.length, 3);
  assert.ok(opts.includes(item.card.meaning));
  const wrongIdx = opts.findIndex(o => o !== item.card.meaning);
  a.click({ '[data-extra-daily-answer]': a.btn({ 'data-extra-daily-answer': `${item.card.id}:${wrongIdx}` }) });
  assert.ok(a.run(`progress.dailyProgress[todayKey()+":es"].includes("${item.card.id}")`));
  assert.equal(a.run(`!!progress.known["es:${item.card.id}"]`), false);
  assert.equal(a.run(`!!progress.srs["es:${item.card.id}"]`), false);
  // locked: answering again does not duplicate
  a.click({ '[data-extra-daily-answer]': a.btn({ 'data-extra-daily-answer': `${item.card.id}:0` }) });
  assert.equal(a.run(`progress.dailyProgress[todayKey()+":es"].length`), 1);
  // finish remaining four, then completion requires all five
  const rest = a.run('dailyItems(trackById("es")).slice(1).map(x=>x.card.id)');
  for (const id of rest) a.click({ '[data-extra-daily-answer]': a.btn({ 'data-extra-daily-answer': `${id}:0` }) });
  a.click({ '[data-extra-daily-done]': a.btn({ 'data-extra-daily-done': '1' }) });
  assert.equal(a.run('progress.daily[todayKey()+":es"]'), true);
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
  a.run('view={name:"extra",track:"es",mode:"daily"}; initExtra("es","daily"); render(false);');
  const key = a.app.innerHTML.match(/data-focus-key="([^"]+)"/)[1];
  const active = a.btn({ 'data-focus-key': key });
  a.document.activeElement = active;
  a.run('render(false)');
  assert.equal(a.app._focused?.attrs['data-focus-key'], key);
  a.run('view={name:"extra",track:"es",mode:"srs"}; initExtra("es","srs"); render(false);');
  assert.match(a.app.innerHTML, /mic-btn[^>]*aria-label=/);
  a.run('view={name:"home"}; render(false);');
  assert.match(a.app.innerHTML, /id="reminder-time" aria-label=/);
  assert.match(a.app.innerHTML, /هلا إسباني/);
});

test('update notice: shows with button, dismiss hides notice only, no repeat same session/version', () => {
  const a = loadApp();
  a.run('showUpdateButton("hala-app-v99")');
  assert.equal(a.els['update-notice'].hidden, false);
  assert.equal(a.els['update-app-btn'].hidden, false);
  assert.equal(a.els['install-app-btn'].hidden, true);
  assert.match(a.els['update-notice-text'].textContent, /تحديث جديد/);
  assert.match(a.els['update-notice-text'].textContent, /v99/, 'notice names the new version');
  // dismiss
  a.els['update-notice-close'].handlers.click.forEach(fn => fn());
  assert.equal(a.els['update-notice'].hidden, true);
  assert.equal(a.els['update-app-btn'].hidden, false);
  // same version again in same session: notice stays dismissed, button remains
  a.run('showUpdateButton("hala-app-v99")');
  assert.equal(a.els['update-notice'].hidden, true);
  assert.equal(a.els['update-app-btn'].hidden, false);
  // newer version: notice returns, in English after language switch
  a.run('setUILang("en"); showUpdateButton("hala-app-v100")');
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
  assert.match(html, /https:\/\/hala-espani\.pages\.dev\//);
  // Date.now cache-buster only on the explicit update click (network
  // bypass, never stored); the periodic check stays a plain sw.js fetch.
  assert.match(html, /fetch\('\.\/sw\.js', \{ cache: 'no-store' \}\)/);
  assert.match(sw, /update-check/);
  const a = loadApp();
  assert.match(a.run('TRACKS[0].audioNote'), /غير موثقين/);
  assert.match(a.run('TRACKS[0].audioNote'), /مولّد بالذكاء الاصطناعي/);
  assert.doesNotMatch(html, /real recordings/i);
  assert.doesNotMatch(html, /تسجيلات حقيقية|التسجيل الحقيقي/);
  const sources = fs.readFileSync(path.join(root, 'AUDIO-SOURCES.md'), 'utf8');
  assert.match(sources, /es-001/);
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
  assert.match(sw, /caches\.match\(event\.request, \{ ignoreSearch: true \}\)/);
  assert.match(sw, /hit \|\| network\.then/);
  // Background revalidation is registered synchronously.
  assert.ok(sw.indexOf('event.waitUntil(network);') < sw.indexOf('event.respondWith(\n    caches.match'), 'waitUntil before respondWith');
  assert.match(sw, /endsWith\('\/sw\.js'\)/);
  // Boot placeholder + recovery that preserves progress/audio.
  assert.match(html, /id="boot-placeholder"/);
  assert.match(html, /boot-recover/);
  assert.doesNotMatch(html, /caches\.delete\(k\)[^\n]*audio/);
  // Clean boot and boot with prior progress/settings both render home.
  const clean = loadApp();
  assert.match(clean.app.innerHTML, /هلا إسباني|Hala Español/);
  const prior = loadApp({ seed: {
    'hala-progress-v1': JSON.stringify({ lessons: { 'es-1': { done: true } }, known: {}, activities: {} }),
    'hala-settings-v1': JSON.stringify({ uiLang: 'en' }) } });
  assert.match(prior.app.innerHTML, /Spanish|Hala Español/);
  assert.equal(prior.run('progress.lessons["es-1"].done'), true);
});

test('start-lessons section is first in each track, all lessons in order, before topic quiz', () => {
  const a = loadApp();
  for (const [id, count, first] of [['es', 41, 'es-1']]) {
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
  const pageVer = html.match(/APP_SW_CACHE = '(hala-app-v\d+)'/)[1];
  const swVer = sw.match(/APP_CACHE = '(hala-app-v\d+)'/)[1];
  assert.equal(pageVer, swVer);
  // Install must bypass old cache-first handler + HTTP cache.
  assert.doesNotMatch(sw, /cache\.add\(/);
  assert.match(sw, /update-check=' \+ APP_CACHE \+ '-' \+ stamp/);
  assert.match(sw, /const stamp = Date\.now\(\);/);
  assert.match(sw, /cache: 'no-store'/);
  // Update click fetches fresh shell with the bypass marker and writes it
  // into app-shell caches only (audio/settings/progress untouched).
  assert.match(html, /index\.html\?update-check=' \+ Date\.now\(\)/);
  assert.match(html, /k\.indexOf\('hala-app-'\) === 0/);
  // Cloudflare: shell and worker always revalidate.
  const headers = fs.readFileSync(path.join(root, '_headers'), 'utf8');
  assert.match(headers, /\/sw\.js\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\/index\.html\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\/manifest\.webmanifest\n {2}Cache-Control: no-cache/);

  // Functional: run sw.js install with a poisoned old cache. The network
  // serves the fresh shell only to update-check requests; plain requests
  // get the stale page (what the old cache-first handler returned).
  const stores = new Map([['hala-app-v18', new Map([
    ['./index.html', 'OLD-PAGE'], ['./', 'OLD-PAGE']])],
    ['hala-audio-v1', new Map([['a', 'audio']])]]);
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
  assert.equal(stores.has('hala-app-v18'), false);
  assert.equal(stores.get('hala-audio-v1').get('a'), 'audio');
});

test('PWA manifest/icons/persist and dark-mode on-color contrast', () => {
  const man = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(man.id, './');
  // PNG icons are generated locally but cannot be pushed through the
  // UTF-8-only connector yet, so the manifest must not reference them
  // until they are uploaded; current Chrome accepts the SVG icons.
  assert.ok(man.icons.length >= 3 && man.icons.every(i => i.src === 'icon.svg'));
  assert.equal(man.prefer_related_applications, false);
  assert.ok(man.related_applications.some(a => a.platform === 'webapp'));
  for (const [file, size] of [['icon-192.png',192],['icon-512.png',512],['icon-maskable-512.png',512],['icon-180.png',180]]) {
    const buf = fs.readFileSync(path.join(root, file));
    assert.equal(buf.toString('ascii', 1, 4), 'PNG', file + ' is a PNG');
    assert.equal(buf.readUInt32BE(16), size, file + ' width');
    assert.equal(buf.readUInt32BE(20), size, file + ' height');
  }
  assert.ok(man.icons.some(i => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(man.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
  assert.doesNotMatch(html, /icon-\d+\.png/);
  assert.match(html, /rel="apple-touch-icon" sizes="180x180" href="icon\.svg"/);
  for (const i of man.icons) assert.ok(fs.existsSync(path.join(root, i.src)), i.src + ' exists in repo');
  for (const ref of [...html.matchAll(/(?:href|src)="(?!https?:|data:|#)([^"]+)"/g)].map(m => m[1])) {
    assert.ok(fs.existsSync(path.join(root, ref.split('?')[0])), 'referenced asset exists: ' + ref);
  }
  assert.match(html, /navigator\.storage\.persist\(\)/);
  // White text only on light-mode colors; dark mode uses dark text.
  assert.match(html, /--on-color: #ffffff;/);
  assert.match(html, /--on-color: #171310;/);
  assert.doesNotMatch(html, /fg = "#fff"|fg = '#fff'/);
  assert.match(html, /\.btn-main \{[^}]*color: var\(--on-color\)/s);
  assert.match(html, /\.listen \.spk \{[^}]*color: var\(--on-color\)/s);
  assert.match(html, /\.lesson-num \{[^}]*color: var\(--on-color\)/s);
});

test('SW install is atomic: shell failure rejects, optional failure does not', async () => {
  async function runInstall(failUrl) {
    const stores = new Map();
    const handlers = {};
    let skipped = false;
    const selfMock = { addEventListener: (t, fn) => { handlers[t] = fn; },
      skipWaiting: async () => { skipped = true; }, clients: { claim: async () => {} },
      registration: { scope: 'https://kalamna-app.pages.dev/' },
      location: { origin: 'https://kalamna-app.pages.dev' } };
    const cachesMock = { open: async name => {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = stores.get(name);
        return { put: async (u, r) => m.set(String(u), await r.text()),
                 keys: async () => [...m.keys()].map(url => ({ url })),
                 delete: async u => m.delete(String(u)) };
      }, keys: async () => [...stores.keys()], delete: async n => stores.delete(n),
      match: async () => undefined };
    const fetchMock = async url => {
      const u = String(url);
      assert.match(u, /update-check=hala-app-v14-\d+/, 'timestamped marker');
      if (u.startsWith(failUrl)) return { ok: false, status: 500, text: async () => 'err', clone() { return this; } };
      return { ok: true, text: async () => 'FRESH', clone() { return this; } };
    };
    const ctx = vm.createContext({ self: selfMock, caches: cachesMock, fetch: fetchMock, URL, Response, console, setTimeout, Date });
    vm.runInContext(sw, ctx);
    let done; handlers.install({ waitUntil: p => { done = p; } });
    let err = null;
    try { await done; } catch (e) { err = e; }
    return { err, skipped, stores };
  }
  const shellFail = await runInstall('./index.html?');
  assert.ok(shellFail.err, 'install rejects when index.html fails');
  assert.equal(shellFail.skipped, false, 'no skipWaiting on failed install');
  const rootFail = await runInstall('./?');
  assert.ok(rootFail.err, 'install rejects when ./ fails');
  assert.equal(rootFail.skipped, false);
  const optFail = await runInstall('./icon.svg?');
  assert.equal(optFail.err, null, 'optional asset failure is tolerated');
  assert.equal(optFail.skipped, true);
});

test('update flow: numeric compare, waiting worker offline, stale shell refused', async () => {
  // Older server version is not an update; newer shows with its number.
  let swText = "const APP_CACHE = 'hala-app-v0';";
  const a = loadApp({ fetch: async url => ({ ok: true, text: async () => swText, json: async () => ({}) }) });
  await a.run('checkForAppUpdate()');
  assert.equal(a.els['update-app-btn'].hidden, true, 'v9 is not newer than v22');
  swText = "const APP_CACHE = 'hala-app-v99';";
  await a.run('checkForAppUpdate()');
  assert.equal(a.els['update-app-btn'].hidden, false);
  assert.match(a.els['update-notice-text'].textContent, /v99/);
  // Waiting worker: button stays even if the check then fails (offline).
  const b = loadApp({ fetch: async () => { throw new Error('offline'); } });
  b.run('swRegistration = { waiting: { postMessage() {} } };');
  await b.run('checkForAppUpdate()');
  assert.equal(b.els['update-app-btn'].hidden, false, 'waiting worker keeps button offline');
  // Click with a waiting worker activates it without any network fetch.
  let posted = null, fetches = 0;
  const c = loadApp({ fetch: async () => { fetches++; throw new Error('offline'); } });
  c.run('swRegistration = { waiting: { postMessage: m => { globalThis.__posted = m; } } };');
  c.els['update-app-btn'].textContent = '🔄 حدّث التطبيق';
  c.els['update-app-btn'].handlers.click.forEach(fn => fn.call(c.els['update-app-btn']));
  assert.equal(c.run('globalThis.__posted && globalThis.__posted.type'), 'SKIP_WAITING');
  assert.equal(fetches, 0, 'no network fetch when a worker is waiting');
  // Stale (not newer) fresh shell: refused, nothing written, button restored.
  const d = loadApp();
  d.els['update-app-btn'].textContent = '🔄 حدّث التطبيق';
  d.els['update-app-btn'].handlers.click.forEach(fn => fn.call(d.els['update-app-btn']));
  await tick(); await tick();
  assert.equal(d.els['update-app-btn'].disabled, false);
  assert.equal(d.els['update-app-btn'].textContent, '🔄 حدّث التطبيق');
  assert.equal(d.cacheStore.size, 0, 'stale shell was not written to any cache');
});

test('history: extra screens restore, unknown mode rejected', () => {
  const a = loadApp();
  for (const mode of ['dialogues', 'srs', 'writing', 'daily', 'cert']) {
    const e = a.run(`parseHistoryEntry({ view: { name: "extra", track: "es", mode: "${mode}" }, depth: 2 })`);
    assert.equal(e.view.name, 'extra'); assert.equal(e.view.mode, mode); assert.equal(e.depth, 2);
  }
  assert.equal(a.run('parseHistoryEntry({ view: { name: "extra", track: "es", mode: "nope" }, depth: 1 })'), null);
  assert.equal(a.run('parseHistoryEntry({ view: { name: "extra", track: "xx", mode: "srs" }, depth: 1 })'), null);
});

test('daily choice survives language switch; legacy meaning text migrates', () => {
  const a = loadApp();
  a.run('view={name:"extra",track:"es",mode:"daily"}; initExtra("es","daily"); render(false);');
  const item = a.run('dailyItems(trackById("es"))[0]');
  const opts = a.run('dailyOptionsFor(trackById("es"), dailyItems(trackById("es"))[0])');
  const rightIdx = opts.indexOf(item.card.meaning);
  a.click({ '[data-extra-daily-answer]': a.btn({ 'data-extra-daily-answer': `${item.card.id}:${rightIdx}` }) });
  assert.equal(a.run(`progress.dailyChoices[todayKey()+":es"]["${item.card.id}"]`), 'correct');
  a.run('setUILang("en"); view={name:"extra",track:"es",mode:"daily"}; render(false);');
  assert.match(a.app.innerHTML, /Correct ✅/, 'still correct in English');
  assert.doesNotMatch(a.app.innerHTML, /Not that one/);
  // Legacy: stored Arabic meaning text migrates to the stable key.
  const b = loadApp();
  const it2 = b.run('dailyItems(trackById("es"))[0]');
  b.run(`progress.dailyProgress[todayKey()+":es"]=["${it2.card.id}"];
         progress.dailyChoices[todayKey()+":es"]={"${it2.card.id}": ${JSON.stringify(it2.card.meaning)}};
         view={name:"extra",track:"es",mode:"daily"}; initExtra("es","daily"); render(false);`);
  assert.equal(b.run(`progress.dailyChoices[todayKey()+":es"]["${it2.card.id}"]`), 'correct');
});

test('stored progress/settings are sanitized; knownCount counts true only; score escaped', () => {
  const bad = {
    lessons: { 'es:es-1': { score: '<img src=x onerror=alert(1)>', total: 5 }, 'es:es-2': { score: 3, total: 5 } },
    known: { 'es:es-1-1': true, 'es:es-1-2': 'yes', 'es:es-1-3': 1 },
    activities: { 'listening:es': { best: '<b>9</b>', total: 10, attempts: 'x' } },
    srs: { 'es:es-1-1': { box: 'high', due: '2026-01-01' }, 'es:es-1-2': { box: 3, due: '2026-01-01' } },
    daily: { '2026-01-01:es': true, '2026-01-02:es': 'yes' },
    dailyProgress: 'nope', dailyChoices: [1, 2],
    writing: { es: { attempts: 'many', correct: 99 }, so: 'nope' }
  };
  const a = loadApp({ seed: { 'hala-progress-v1': JSON.stringify(bad),
    'hala-settings-v1': JSON.stringify({ uiLang: 'fr', reminderEnabled: 'yes', reminderTime: '<script>' }) } });
  assert.equal(a.run('progress.lessons["es:es-1"].score'), null);
  assert.equal(a.run('progress.lessons["es:es-2"].score'), 3, 'valid progress kept');
  assert.equal(a.run('knownCount("es")'), 1);
  assert.equal(a.run('progress.srs["es:es-1-1"]'), undefined, 'non-numeric srs box dropped');
  assert.equal(a.run('progress.srs["es:es-1-2"].box'), 3);
  assert.deepEqual(JSON.parse(a.run('JSON.stringify(progress.dailyProgress)')), {});
  assert.deepEqual(JSON.parse(a.run('JSON.stringify(progress.dailyChoices)')), {});
  assert.equal(a.run('progress.writing.es.attempts'), 0);
  assert.equal(a.run('progress.writing.so'), undefined);
  assert.equal(a.run('progress.activities["listening:es"].best'), null);
  assert.deepEqual(JSON.parse(a.run('JSON.stringify(loadSettings())')), {});
  const b = loadApp({ seed: { 'hala-settings-v1': '"just a string"' } });
  assert.deepEqual(JSON.parse(b.run('JSON.stringify(loadSettings())')), {});
  // Even unsanitized in-memory values are escaped at insertion.
  a.run('progress.lessons["es:es-1"]={score:"<img src=x>",total:"<b>5</b>"}; lessonsOpen.es=true;');
  const out = a.run('trackHTML(trackById("es"))');
  assert.doesNotMatch(out, /<img src=x>/);
  assert.match(out, /&lt;img src=x&gt;/);
});

test('reset track clears lessons, known, SRS, daily/streak, writing and activities', () => {
  const a = loadApp();
  a.run(`progress.lessons={"es:es-1":{score:5,total:5}};
    progress.known={"es:es-1-1":true};
    progress.srs={"es:es-1-1":{box:2,due:"2026-01-01"}};
    progress.daily={"2026-01-01:es":true};
    progress.dailyProgress={"2026-01-01:es":["es-1-1"]};
    progress.dailyChoices={"2026-01-01:es":{"es-1-1":"correct"}};
    progress.writing={es:{attempts:3,correct:2}};
    progress.activities={"listening:es":{best:9,total:10,attempts:1}};
    view={name:"track",track:"es"}; render(false);`);
  a.click({ '[data-reset-yes]': a.btn({ 'data-reset-yes': '1' }) });
  const left = JSON.parse(a.run('JSON.stringify(progress)'));
  assert.deepEqual(Object.keys(left.lessons), []);
  assert.deepEqual(Object.keys(left.known), []);
  assert.deepEqual(Object.keys(left.srs), []);
  assert.deepEqual(Object.keys(left.daily), []);
  assert.deepEqual(Object.keys(left.dailyProgress), []);
  assert.deepEqual(Object.keys(left.dailyChoices), []);
  assert.deepEqual(Object.keys(left.writing), []);
  assert.deepEqual(Object.keys(left.activities), []);
});

test('SRS batch end shows remaining due count and next-batch button', () => {
  const a = loadApp();
  a.run('view={name:"extra",track:"es",mode:"srs"}; initExtra("es","srs");');
  // Grade the whole first batch of 20 into the future.
  a.run(`extraState.srsQueue.forEach(x=>{progress.srs["es:"+x.card.id]={box:1,due:"2999-01-01"};});
         extraState.srsIdx=extraState.srsQueue.length; extraState.srsDone=20; render(false);`);
  assert.match(a.app.innerHTML, /لسه عندك 390 بطاقة مستحقة/);
  assert.match(a.app.innerHTML, /كمّل الدفعة اللي بعدها/);
  assert.doesNotMatch(a.app.innerHTML, /خلصت مراجعة النهاردة/);
});

test('certificate wording only on full completion', () => {
  const a = loadApp();
  assert.match(a.run('certText(trackById("es"))'), /ملخص إنجاز/);
  assert.doesNotMatch(a.run('certText(trackById("es"))'), /شهادة إتمام/);
  a.run('TRACKS[0].lessons.forEach(l=>{progress.lessons["es:"+l.id]={score:5,total:5};});');
  assert.match(a.run('certText(trackById("es"))'), /شهادة إتمام دورة/);
  a.run('setUILang("en")');
  assert.match(a.run('certText(trackById("es"))'), /completion certificate/);
  assert.match(html, /certComplete \? "Course completion certificate" : "Achievement summary"/);
});

test('grammar options are shuffled with recomputed answer position', () => {
  const a = loadApp();
  const positions = new Set();
  for (let trial = 0; trial < 40; trial++) {
    a.run('view={name:"extra",track:"es",mode:"dialogues"}; initExtra("es","dialogues");');
    const q = a.run('EXTRA.es.grammarQuiz[0]');
    const order = a.run('grammarOrderFor("es",0)');
    assert.deepEqual([...order].sort(), [0, 1, 2].slice(0, q.options.length).sort());
    positions.add(order.indexOf(q.answer));
  }
  assert.ok(positions.size > 1, 'answer position varies: ' + [...positions]);
  // Clicking the shuffled correct position scores.
  a.run('view={name:"extra",track:"es",mode:"dialogues"}; initExtra("es","dialogues"); render(false);');
  const pos = a.run('grammarOrderFor("es",0).indexOf(EXTRA.es.grammarQuiz[0].answer)');
  a.click({ '[data-extra-grammar-answer]': a.btn({ 'data-extra-grammar-answer': String(pos) }) });
  assert.equal(a.run('extraState.grammarScore'), 1);
});

test('listening result records activity exactly once', () => {
  const a = loadApp();
  a.run('view={name:"listening",track:"es"}; initListening("es"); listening.idx=listening.questions.length; listening.score=7; render(false); render(false);');
  assert.equal(a.run('progress.activities["listening:es"].attempts'), 1);
  assert.equal(a.run('progress.activities["listening:es"].best'), 7);
});

test('sentence exercises keep Spanish accents; writing Enter and empty check', () => {
  assert.match(html, /normalizeSpeech\(eq3\.shuffled\[pos\]\.w, exercises\.track\)/);
  assert.match(html, /normalizeSpeech\(w, track\.id\) !== normalizeSpeech\(answer, track\.id\)/);
  const a = loadApp();
  assert.notEqual(a.run('normalizeSpeech("sí","es")'), a.run('normalizeSpeech("si","es")'));
  a.run('view={name:"extra",track:"es",mode:"writing"}; initExtra("es","writing"); render(false);');
  // Empty check: no attempt, item not locked.
  a.run('document.getElementById("extra-write-input").value = "   ";');
  a.click({ '[data-extra-write-check]': a.btn({ 'data-extra-write-check': '1' }) });
  assert.equal(a.run('(progress.writing.es||{}).attempts || 0'), 0);
  assert.match(a.app.innerHTML, /الفاضي مش بيتحسب/);
  // Enter in the input = check.
  a.run('document.getElementById("extra-write-input").value = extraState.writePool[0].target;');
  const keyHandlers = a.app.handlers.keydown || [];
  assert.ok(keyHandlers.length >= 1, 'keydown handler registered');
  keyHandlers.forEach(fn => fn({ key: 'Enter', target: { id: 'extra-write-input' }, preventDefault() {} }));
  assert.equal(a.run('progress.writing.es.attempts'), 1);
  assert.equal(a.run('progress.writing.es.correct'), 1);
});

test('findVoiceFor matches primary subtag only (sot-ZA is not Spanish)', () => {
  const a = loadApp();
  a.run('window.speechSynthesis.getVoices = () => [{lang:"sot-ZA"},{lang:"es_ES"}];');
  assert.equal(a.run('findVoiceFor("es").lang'), 'es_ES');
  a.run('window.speechSynthesis.getVoices = () => [{lang:"sot-ZA"}];');
  assert.equal(a.run('findVoiceFor("es")'), undefined);
});

test('respellSpanish keeps j/g(e,i) and breaks reunión diphthong', () => {
  const a = loadApp();
  for (const [word, expected] of [['hijo','ee-hoh'],['trabajo','trah-bah-hoh'],['viaje','byah-heh'],
                                  ['rojo','roh-hoh'],['tarjeta','tahr-heh-tah'],['gente','hehn-teh'],
                                  ['reunión','reh-oo-nyohn'],['hola','oh-lah']]) {
    assert.equal(a.run(`respellSpanish(${JSON.stringify(word)})`), expected, word);
  }
});

test('English leaks fixed; generated badge; audio counter range; share restore', () => {
  const a = loadApp();
  a.run('setUILang("en"); view={name:"home"}; render(false);');
  assert.match(a.app.innerHTML, /Daily reminder is off/);
  assert.doesNotMatch(a.app.innerHTML, /التذكير اليومي مش مفعّل/);
  a.run('view={name:"listening",track:"es"}; initListening("es"); listening.chosen=0; render(false);');
  assert.match(a.app.innerHTML, /The word was/);
  assert.doesNotMatch(a.app.innerHTML, /الكلمة كانت/);
  a.run('view={name:"extra",track:"es",mode:"dialogues"}; initExtra("es","dialogues"); extraState.roleChoice=0; render(false);');
  assert.match(a.app.innerHTML, /Approximate pronunciation:/);
  assert.doesNotMatch(a.app.innerHTML, /· النطق التقريبي:/);
  assert.match(a.app.innerHTML, /Browser-generated voice/, 'generated dialogue badge in English');
  const b = loadApp();
  b.run('view={name:"extra",track:"es",mode:"dialogues"}; initExtra("es","dialogues"); render(false);');
  assert.match(b.app.innerHTML, /صوت متصفح مولّد/, 'generated dialogue badge in Arabic');
  assert.match(html, /num >= 1 && num <= 410/);
  assert.match(html, /من 410 صوتًا/);
  assert.match(html, /shareBtn\.textContent = UI_LANG === "en" \? "🔗 Share app" : "🔗 مشاركة التطبيق";/);
  assert.match(html, /btn\.textContent = enUI \? 'Updating…' : 'جاري التحديث…';/);
  assert.match(html, /enHelp[\s\S]{0,200}Chrome has not offered the direct install prompt/);
});


test('P0: failed Spanish recording errors with retry, never generated fallback', () => {
  const startPlay = html.slice(html.indexOf('function startPlay'), html.indexOf('/* ================= shared bits'));
  assert.doesNotMatch(startPlay.slice(startPlay.indexOf('var retry')), /speakText/);
  assert.match(startPlay, /notifyAudioError\(retry\)/);
  assert.match(html, /audio\.recordingError/);
  assert.match(html, /audio\.retry/);
});

test('mic privacy: disclosure, explicit consent, on-device preference, no storage', () => {
  const a = loadApp({ confirms: [false] });
  a.run('startPronunciation("es","Hola")');
  assert.equal(a.run('loadSettings().micConsent'), false);
  assert.match(html, /mic\.privacy/);
  assert.match(html, /processLocally = true/);
  assert.match(html, /does not store your recordings/);
  assert.doesNotMatch(html, /MediaRecorder/);
});

test('storage fallback warns immediately, distinguishes session, offers export', () => {
  const failingLocal = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem() {} };
  const a = loadApp({ local: failingLocal });
  a.run('progress.known["es:es-1-1"]=true; saveProgress();');
  assert.equal(a.run('progressStorageMode'), 'session');
  assert.match(html, /storage\.sessionWarning/);
  assert.match(html, /storage\.exportNow/);
  a.run('view={name:"home"}; render(false);');
  assert.match(a.app.innerHTML, /progress-storage-status/);
  assert.match(a.app.innerHTML, /مؤقت لجلسة المتصفح فقط/);
});

test('el agua, pronunciation consistency and audio provenance', () => {
  assert.match(html, /agua مؤنثة، لكنها تأخذ el في المفرد لأنها تبدأ بـa مشددة \(el agua\)/);
  assert.match(html, /el agua fría/);
  assert.match(html, /las aguas/);
  assert.match(html, /agua is feminine, but it takes el in the singular/);
  assert.match(html, /English guide uses seseo/);
  assert.match(html, /recordings’ dialect is not documented/);
  assert.match(html, /pron\.approx/);
  assert.doesNotMatch(html, /somali|Somali|صومال/i);
  const doc = fs.readFileSync(path.join(root, 'AUDIO-SOURCES.md'), 'utf8');
  assert.equal((doc.match(/^\| es-\d{3} \|/gm) || []).length, 410);
  assert.match(doc, /AI-generated/);
});

test('merge semantics keep stats; daily is retrieval not listening; lang/dir; headers; stable keys', () => {
  const a = loadApp();
  const merged = JSON.parse(a.run(`JSON.stringify(mergeProgress(
    {lessons:{"es:es-1":{score:3,total:5,done:true}},known:{},activities:{"listening:es":{best:8,last:8,total:10,attempts:2,updatedAt:"2026-01-01"}},
     srs:{"es:es-1-1":{box:2,due:"2026-01-02"}},daily:{},dailyProgress:{"2026-01-01:es":["es-1-1"]},
     dailyChoices:{"2026-01-01:es":{"es-1-1":"wrong:es-1-2"}},writing:{es:{attempts:9,correct:2}},updatedAt:"2026-01-01"},
    {lessons:{"es:es-1":{score:5,total:5}},known:{},activities:{"listening:es":{best:6,last:6,total:10,attempts:7,updatedAt:"2026-01-02"}},
     srs:{"es:es-1-1":{box:2,due:"2026-01-05"}},daily:{},dailyProgress:{"2026-01-01:es":["es-1-2"]},
     dailyChoices:{"2026-01-01:es":{"es-1-1":"correct"}},writing:{es:{attempts:4,correct:4}},updatedAt:"2026-01-02"}))`));
  assert.equal(merged.lessons['es:es-1'].score, 5);
  assert.equal(merged.lessons['es:es-1'].done, true);
  assert.equal(merged.activities['listening:es'].best, 8);
  assert.equal(merged.activities['listening:es'].attempts, 7);
  assert.equal(merged.activities['listening:es'].last, 6);
  assert.equal(merged.writing.es.attempts, 9);
  assert.equal(merged.writing.es.correct, 4);
  assert.equal(merged.srs['es:es-1-1'].due, '2026-01-05');
  assert.deepEqual(merged.dailyProgress['2026-01-01:es'], ['es-1-1', 'es-1-2']);
  assert.equal(merged.dailyChoices['2026-01-01:es']['es-1-1'], 'correct');
  assert.match(html, /مش اختبار استماع/);
  assert.match(html, /not a listening test/);
  assert.match(html, /class="tgt" lang=/);
  assert.match(html, /setAttribute\("lang", view\.track\)/);
  const headers = fs.readFileSync(path.join(root, '_headers'), 'utf8');
  assert.match(headers, /Content-Security-Policy:/);
  assert.match(headers, /Permissions-Policy: microphone=\(self\)/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
  for (const k of ['home.settingsTitle', 'home.export', 'lessons.title', 'lessons.choose', 'storage.session'])
    assert.ok(html.includes('"' + k + '"'), k);
});

test('review P1-1: boot repair unregisters only own-scope service worker', () => {
  assert.match(html, /regs\.filter\(function \(r\) \{ return r\.scope === ownScope; \}\)/);
  assert.match(html, /new URL\("\.\/", window\.location\.href\)\.href/);
  assert.doesNotMatch(html, /regs\.map\(function \(r\) \{ return r\.unregister/);
});

test('review P1-2: import backup failure asks, cancel leaves progress unchanged', async () => {
  const seedProgress = { lessons: { 'es:es-1': { score: 5, total: 5 } }, known: {}, activities: {} };
  const m = new Map([['hala-progress-v1', JSON.stringify(seedProgress)]]);
  const local = { getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => { if (k === 'lang-progress-backup-before-import') throw new Error('quota'); m.set(k, String(v)); },
    removeItem: k => m.delete(k), _m: m };
  const incoming = { app: 'hala-espani-app', version: 3,
    progress: { lessons: { 'es:es-2': { score: 3, total: 5 } }, known: {}, activities: {} } };
  const target = () => ({ hasAttribute: n => n === 'data-import-progress',
    files: [{ text: async () => JSON.stringify(incoming) }], value: 'x' });
  // replace=yes, continue-without-backup=no -> cancelled untouched
  const a = loadApp({ local, confirms: [true, false] });
  a.dispatch('change', target()); await tick();
  assert.equal(a.run('Object.keys(progress.lessons).length'), 1);
  assert.equal(a.run('progress.lessons["es:es-1"].score'), 5);
  // replace=yes, continue-without-backup=yes -> imports, no backup claimed/stored
  const b = loadApp({ local, confirms: [true, true] });
  b.dispatch('change', target()); await tick();
  assert.equal(b.run('progress.lessons["es:es-2"].score'), 3);
  assert.equal(m.has('lang-progress-backup-before-import'), false);
  assert.match(html, /من غير نسخة احتياطية من تقدمك السابق، زي ما اخترت/);
  assert.match(html, /backupSaved = window\.localStorage\.getItem\("lang-progress-backup-before-import"\) === backupRaw/);
});

test('review P1-2: import save failure / session-only is not claimed permanent', async () => {
  const incoming = { app: 'hala-espani-app', version: 3,
    progress: { lessons: { 'es:es-2': { score: 3, total: 5 } }, known: {}, activities: {} } };
  const target = () => ({ hasAttribute: n => n === 'data-import-progress',
    files: [{ text: async () => JSON.stringify(incoming) }], value: 'x' });
  const m = new Map();
  const local = { getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => { if (k === 'hala-progress-v1') throw new Error('quota'); m.set(k, String(v)); },
    removeItem: k => m.delete(k), _m: m };
  // local save fails -> session fallback -> temporary, backup verified present
  const a = loadApp({ local, confirms: [true] });
  a.dispatch('change', target()); await tick();
  assert.equal(a.run('progressStorageMode'), 'session');
  assert.equal(m.has('lang-progress-backup-before-import'), true);
  assert.match(html, /الحفظ مؤقت في الجلسة دي بس ومش دائم/);
  // both storages fail -> saveProgress false branch, no permanent-success claim
  const b = loadApp({ local, confirms: [true] });
  b.run('window.sessionStorage.setItem = function () { throw new Error("quota"); };');
  b.dispatch('change', target()); await tick();
  assert.equal(b.run('progressStorageMode'), 'none');
  assert.match(html, /var importSaved = saveProgress\(\);/);
  assert.match(html, /if \(!importSaved\)/);
});

test('review P2: mic consent withdraw, home lang/dir, reduced motion, APP_URL, version sync', () => {
  const a = loadApp({ seed: { 'hala-settings-v1': JSON.stringify({ micConsent: true }) } });
  a.run('view={name:"home"}; render(false);');
  assert.match(a.app.innerHTML, /data-withdraw-mic-consent/);
  assert.match(a.app.innerHTML, /lang="es" dir="ltr"/);
  a.click({ '[data-withdraw-mic-consent]': {} });
  assert.equal(a.run('loadSettings().micConsent'), false);
  assert.equal(a.run('activeRecognition'), null);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?transition: none !important/);
  assert.equal((html.match(/var APP_URL =/g) || []).length, 1);
  assert.match(html, /var APP_URL = "https:\/\/hala-espani\.pages\.dev\/";/);
  assert.doesNotMatch(html, /kalamna-app\.pages\.dev\/hala/);
  assert.match(a.run('certText(TRACKS[0])'), /https:\/\/hala-espani\.pages\.dev\//);
  const pageVer = html.match(/APP_SW_CACHE = '(hala-app-v\d+)'/)[1];
  const swVer = sw.match(/APP_CACHE = '(hala-app-v\d+)'/)[1];
  assert.equal(pageVer, swVer);
  assert.equal(pageVer, 'hala-app-v14');
});

test('A1 expansion: 12 new lessons, grammar/dialogues/situations, gTTS audio packs', () => {
  const a = loadApp();
  const titles = JSON.parse(a.run('JSON.stringify(TRACKS[0].lessons.slice(11,23).map(l=>l.id))'));
  assert.deepEqual(titles, Array.from({length:12},(_,i)=>'es-'+(12+i)));
  assert.equal(a.run('EXTRA.es.dialogues.length'), 24);
  assert.equal(a.run('EXTRA.es.grammar.length'), 17);
  assert.equal(a.run('EXTRA.es.situations.length'), 8);
  assert.equal(a.run('EXTRA.es.grammarQuiz.length'), 30);
  assert.match(a.run('TRACKS[0].audioNote'), /Google Translate TTS/);
  assert.match(a.run('TRACKS[0].tagline'), /A1/);
  for (let n = 12; n <= 23; n++) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'audio', 'es-' + n + '.json'), 'utf8'));
    assert.equal(Object.keys(pkg).length, 10);
    for (const v of Object.values(pkg)) assert.match(v, /^data:audio\/mpeg;base64,/);
  }
});

test('v5 Rashid fixes: 6 new units, phone/zapatos/grammar fixes, A1 performance check', () => {
  const a = loadApp();
  const ids = JSON.parse(a.run('JSON.stringify(TRACKS[0].lessons.slice(23,29).map(l=>l.id))'));
  assert.deepEqual(ids, ['es-24','es-25','es-26','es-27','es-28','es-29']);
  assert.equal(a.run('EXTRA.es.dialogues.length'), 24);
  assert.equal(a.run('EXTRA.es.grammar.length'), 17);
  assert.equal(a.run('EXTRA.es.situations.length'), 8);
  assert.equal(a.run('EXTRA.es.grammarQuiz.length'), 30);
  assert.match(html, /Mi número empieza por cero diez/);
  assert.doesNotMatch(html, /Mi número es el cero diez/);
  assert.match(html, /la estación de metro/);
  assert.doesNotMatch(html, /la parada del metro/);
  assert.match(html, /أدوات الملكية والإشارة/);
  assert.match(html, /الأحذية دي غالية/);
  assert.match(html, /vosotros/);
  assert.match(html, /a1check/);
  assert.match(html, /مش شهادة CEFR/);
  for (let n = 24; n <= 29; n++) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'audio', 'es-' + n + '.json'), 'utf8'));
    assert.equal(Object.keys(pkg).length, 10);
  }
  a.run('view={name:"extra",track:"es",mode:"a1check"}; initExtra("es","a1check"); render(false);');
  assert.match(a.app.innerHTML, /فحص A1 النهائي/);
  assert.match(a.app.innerHTML, /Fecha de nacimiento/);
});

test('v6 Rashid final fixes: numbers drill, free-speech A1, voice preference, labels', () => {
  const a = loadApp();
  // numbers formation + drill
  assert.match(html, /veintiuno/);
  assert.match(html, /cuarenta y cinco/);
  assert.match(html, /data-num-new/);
  assert.equal(a.run('spanishNumber(0)'), 'cero');
  assert.equal(a.run('spanishNumber(9)'), 'nueve');
  assert.equal(a.run('spanishNumber(16)'), 'dieciséis');
  assert.equal(a.run('spanishNumber(22)'), 'veintidós');
  assert.equal(a.run('spanishNumber(31)'), 'treinta y uno');
  assert.equal(a.run('spanishNumber(45)'), 'cuarenta y cinco');
  assert.equal(a.run('spanishNumber(99)'), 'noventa y nueve');
  assert.equal(a.run('spanishNumber(100)'), 'cien');
  // free-speech A1 check, no fixed sentence
  assert.match(html, /data-a1-speak/);
  assert.match(html, /startFreeSpeech/);
  assert.doesNotMatch(html, /data-pronounce-text="Hola, me llamo"/);
  assert.match(html, /¿De dónde eres\?/);
  assert.match(html, /¿Con quién vives\?/);
  // listening label honesty
  assert.match(html, /استمع إلى قراءة جديدة مولّدة من المتصفح/);
  assert.doesNotMatch(html, /اسمع التسجيل الجديد/);
  // voice preference es-ES over es-MX
  a.run('window.speechSynthesis.getVoices = () => [{lang:"es-MX"},{lang:"es-ES"}];');
  assert.equal(a.run('findVoiceFor("es").lang'), 'es-ES');
  a.run('window.speechSynthesis.getVoices = () => [{lang:"es-MX"}];');
  assert.equal(a.run('findVoiceFor("es").lang'), 'es-MX');
  // P2 text fixes
  assert.match(html, /Mi número es: seis, uno/);
  assert.doesNotMatch(html, /Mi número es el seis/);
  assert.match(html, /Mi fecha de nacimiento es el cinco de mayo/);
  assert.doesNotMatch(html, /Nací el cinco/);
  assert.match(html, /الماضي المركب القريب \(pretérito perfecto\)/);
  assert.doesNotMatch(html, /الماضي التام/);
  assert.match(html, /personas مؤنثة نحويًا/);
  // docs
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /41 درسًا و410 بطاقة/);
  const audioDoc = fs.readFileSync(path.join(root, 'AUDIO-SOURCES.md'), 'utf8');
  assert.match(audioDoc, /Per-clip index \(410 clips\)/);
  assert.match(audioDoc, /redistribution terms are not proven/);
  assert.match(audioDoc, /Last audited: 2026-12-22/);
  // a1check renders free-speech button
  a.run('view={name:"extra",track:"es",mode:"a1check"}; initExtra("es","a1check"); render(false);');
  assert.match(a.app.innerHTML, /data-a1-speak/);
  assert.match(a.app.innerHTML, /a1-transcript/);
});

test('v8 grammar & conjugation: verb tables, trainer, progress, new topics', () => {
  const a = loadApp();
  assert.equal(a.run('EXTRA.es.verbs.length'), 35);
  assert.equal(a.run('EXTRA.es.verbSentences.length'), 20);
  const forms = id => JSON.parse(a.run(`JSON.stringify(EXTRA.es.verbs.find(v=>v[0]==="${id}")[4].split(","))`));
  assert.deepEqual(forms('hablar'), ['hablo','hablas','habla','hablamos','habláis','hablan']);
  assert.deepEqual(forms('querer'), ['quiero','quieres','quiere','queremos','queréis','quieren']);
  assert.deepEqual(forms('poder'), ['puedo','puedes','puede','podemos','podéis','pueden']);
  assert.deepEqual(forms('pedir'), ['pido','pides','pide','pedimos','pedís','piden']);
  assert.deepEqual(forms('ser'), ['soy','eres','es','somos','sois','son']);
  assert.deepEqual(forms('ir'), ['voy','vas','va','vamos','vais','van']);
  assert.deepEqual(forms('levantarse'), ['me levanto','te levantas','se levanta','nos levantamos','os levantáis','se levantan']);
  assert.deepEqual(forms('haber (pretérito perfecto)'), ['he','has','ha','hemos','habéis','han']);
  for (const v of JSON.parse(a.run('JSON.stringify(EXTRA.es.verbs)'))) {
    assert.equal(v[4].split(',').length, 6, v[0]);
    assert.ok(v[1] && v[2] && v[5] && v[6] && v[7], v[0]);
  }
  // trainer renders and answering records progress once
  a.run('view={name:"extra",track:"es",mode:"verbs"}; initExtra("es","verbs"); render(false);');
  assert.match(a.app.innerHTML, /مدرب التصريف/);
  assert.match(a.app.innerHTML, /جداول التصريف/);
  assert.match(a.app.innerHTML, /data-verb-group="irregular"/);
  a.run('extraState.verbQ={type:"mcq",verb:EXTRA.es.verbs[0],pronoun:"yo",answer:"hablo",options:["hablo","hablas"],explain:"x"}; extraState.verbChoice=null; extraState.verbCounted=false; render(false);');
  a.click({ '[data-verb-answer]': a.btn({ 'data-verb-answer': '0' }) });
  assert.equal(a.run('progress.verbs.attempts'), 1);
  assert.equal(a.run('progress.verbs.correct'), 1);
  assert.equal(a.run('extraState.verbStreak'), 1);
  // progress validator + merge keep verbs, drop bad numbers non-strict
  const cleaned = JSON.parse(a.run('JSON.stringify(cleanProgressData({lessons:{},known:{},verbs:{attempts:5,correct:9,bestStreak:3}},false).verbs)'));
  assert.deepEqual(cleaned, { attempts: 5, correct: 5, bestStreak: 3, updatedAt: null });
  const merged = JSON.parse(a.run('JSON.stringify(mergeProgress({verbs:{attempts:2,correct:1,bestStreak:1}},{verbs:{attempts:7,correct:5,bestStreak:4}}).verbs)'));
  assert.equal(merged.attempts, 7); assert.equal(merged.correct, 5); assert.equal(merged.bestStreak, 4);
  // new grammar topics + quiz in both languages
  assert.equal(a.run('EXTRA.es.grammar.length'), 17);
  assert.equal(a.run('EXTRA.es.grammarQuiz.length'), 30);
  assert.match(html, /حروف الجر: a \/ de \/ en \/ con \/ para \/ por/);
  assert.match(html, /المقارنة والتفضيل/);
  a.run('setUILang("en"); view={name:"extra",track:"es",mode:"verbs"}; initExtra("es","verbs"); render(false);');
  assert.match(a.app.innerHTML, /Conjugation trainer/);
  assert.match(a.app.innerHTML, /Conjugation tables/);
});

test('v9 dialogues & listening: 10 new dialogues, listening, dictation, shadowing', () => {
  const a = loadApp();
  assert.equal(a.run('EXTRA.es.dialogues.length'), 24);
  const ids = JSON.parse(a.run('JSON.stringify(EXTRA.es.dialogues.map(d=>d.id))'));
  assert.equal(new Set(ids).size, 24);
  for (const id of ['es-dlg-pharmacy','es-dlg-hotel','es-dlg-market','es-dlg-train-station','es-dlg-phone-appointment','es-dlg-introducing-family','es-dlg-weather-chat','es-dlg-at-work','es-dlg-spanish-class','es-dlg-birthday-invitation'])
    assert.ok(ids.includes(id), id);
  for (const d of JSON.parse(a.run('JSON.stringify(EXTRA.es.dialogues)'))) {
    assert.ok(d.lines.length >= 6, d.id);
    for (const ln of d.lines) assert.ok(ln[0] && ln[1] && ln[2] && ln[3], d.id);
  }
  assert.equal(a.run('EXTRA.es.listening.length'), 18);
  assert.equal(a.run('EXTRA.es.dictation.length'), 12);
  for (const it of JSON.parse(a.run('JSON.stringify(EXTRA.es.listening)'))) {
    assert.ok(it[0] && it[1] && it[2], it[0]);
    assert.equal(it[3].length, it[4].length);
    assert.ok(it[5] >= 0 && it[5] < it[3].length);
    assert.ok(['mcq','tf','fill'].includes(it[6]));
  }
  // listening mode renders, answering records progress once
  a.run('view={name:"extra",track:"es",mode:"listenlab"}; initExtra("es","listenlab"); render(false);');
  assert.match(a.app.innerHTML, /فهم المسموع/);
  assert.match(a.app.innerHTML, /إملاء سمعي/);
  assert.match(a.app.innerHTML, /data-dict-accents/);
  a.run('extraState.listenOrder=[0]; extraState.listenIdx=0; extraState.listenChoice=null; extraState.listenCounted=false; render(false);');
  a.click({ '[data-listen-answer]': a.btn({ 'data-listen-answer': '2' }) });
  assert.equal(a.run('progress.listening.attempts'), 1);
  assert.equal(a.run('progress.listening.correct'), 1);
  // dictation accent-tolerant check via state
  a.run('extraState.dictOrder=[0]; extraState.dictIdx=0; extraState.dictCounted=false; extraState.dictAccents=true; render(false);');
  assert.equal(a.run('stripAccents("áéíóúñ")'), 'aeioun'.replace('n','ñ'));
  // progress validator + merge keep listening
  const cleaned = JSON.parse(a.run('JSON.stringify(cleanProgressData({lessons:{},known:{},listening:{attempts:4,correct:9,bestStreak:2}},false).listening)'));
  assert.deepEqual(cleaned, { attempts: 4, correct: 4, bestStreak: 2, updatedAt: null });
  const merged = JSON.parse(a.run('JSON.stringify(mergeProgress({listening:{attempts:2,correct:1,bestStreak:1}},{listening:{attempts:6,correct:5,bestStreak:3}}).listening)'));
  assert.equal(merged.attempts, 6); assert.equal(merged.correct, 5); assert.equal(merged.bestStreak, 3);
  // shadowing + typed role-play render in dialogues mode
  a.run('view={name:"extra",track:"es",mode:"dialogues"}; initExtra("es","dialogues"); extraState.shadowDlg=14; extraState.shadowIdx=0; render(false);');
  assert.match(a.app.innerHTML, /ترديد سطر سطر/);
  assert.match(a.app.innerHTML, /data-shadow-next/);
  assert.match(a.app.innerHTML, /role-input/);
  assert.match(a.app.innerHTML, /في الصيدلية/);
  // English overlay covers new dialogues + listening UI
  a.run('setUILang("en"); view={name:"extra",track:"es",mode:"dialogues"}; initExtra("es","dialogues"); render(false);');
  assert.match(a.app.innerHTML, /At the pharmacy/);
  assert.match(a.app.innerHTML, /A birthday invitation/);
  a.run('view={name:"extra",track:"es",mode:"listenlab"}; initExtra("es","listenlab"); render(false);');
  assert.match(a.app.innerHTML, /Listening comprehension/);
  assert.match(a.app.innerHTML, /Dictation/);
});

test('v10 skills: speaking, writing, reading, sentence building, cumulative exam', () => {
  const a = loadApp();
  assert.equal(a.run('EXTRA.es.speaking.length'), 10);
  assert.equal(a.run('EXTRA.es.writingTasks.length'), 8);
  assert.equal(a.run('EXTRA.es.reading.length'), 10);
  assert.equal(a.run('EXTRA.es.sentenceBuild.length'), 12);
  for (const p of JSON.parse(a.run('JSON.stringify(EXTRA.es.speaking)'))) {
    assert.ok(p.id && p.t[0] && p.t[1] && p.q.length >= 4 && p.ph.length >= 5 && p.ck.length >= 3, p.id);
  }
  for (const w of JSON.parse(a.run('JSON.stringify(EXTRA.es.writingTasks)'))) {
    assert.ok(w.id && w.t[0] && w.t[1] && w.p[0] && w.p[1] && w.st.length >= 4 && w.wb.length >= 5 && w.model && w.goal >= 4, w.id);
  }
  for (const r of JSON.parse(a.run('JSON.stringify(EXTRA.es.reading)'))) {
    assert.ok(r.id && r.text && r.gl.length >= 3 && r.qs.length === 3, r.id);
    for (const q of r.qs) {
      assert.equal(q[2].length, q[3].length, r.id);
      assert.ok(q[4] >= 0 && q[4] < q[2].length, r.id);
      assert.ok(q[0] && q[1] && q[5] && q[6], r.id);
    }
  }
  // skills mode renders all four tabs (Arabic)
  a.run('view={name:"extra",track:"es",mode:"skills"}; initExtra("es","skills"); render(false);');
  assert.match(a.app.innerHTML, /الكلام والكتابة والقراءة/);
  assert.match(a.app.innerHTML, /اتكلم عن نفسك/);
  assert.match(a.app.innerHTML, /data-skill-speak/);
  assert.match(a.app.innerHTML, /skills-transcript/);
  a.run('skillState().tab="write"; render(false);');
  assert.match(a.app.innerHTML, /عرّف بنفسك/);
  assert.match(a.app.innerHTML, /skill-write-text/);
  assert.match(a.app.innerHTML, /رتّب الجملة/);
  a.run('skillState().tab="read"; render(false);');
  assert.match(a.app.innerHTML, /إعلان المكتبة/);
  assert.match(a.app.innerHTML, /Biblioteca Municipal/);
  assert.match(a.app.innerHTML, /كلمات صعبة/);
  // reading answer records best score
  a.run('skillState().rdIdx=0; skillState().rdAnswers={}; render(false);');
  a.click({ '[data-skill-rd-answer]': a.btn({ 'data-skill-rd-answer': '0:1' }) });
  a.click({ '[data-skill-rd-answer]': a.btn({ 'data-skill-rd-answer': '1:1' }) });
  a.click({ '[data-skill-rd-answer]': a.btn({ 'data-skill-rd-answer': '2:0' }) });
  assert.equal(a.run('progress.skills.reading["rd-notice"]'), 3);
  // sentence building: pick words in correct order and check
  a.run('skillState().tab="write"; skillState().buildIdx=0; skillState().buildPicked=[]; skillState().buildCounted=false; skillState().buildScore=0; skillState().buildTotal=0; render(false);');
  const nWords = a.run('EXTRA.es.sentenceBuild[0][2].replace(/[.]/g,"").split(/\\s+/).length');
  for (let i = 0; i < nWords; i++)
    a.click({ '[data-skill-build-word]': a.btn({ 'data-skill-build-word': String(i) }) });
  a.click({ '[data-skill-build-check]': a.btn({ 'data-skill-build-check': '1' }) });
  assert.equal(a.run('skillState().buildScore'), 1);
  // cumulative exam: 20 mixed questions, full run saves progress
  const secs = JSON.parse(a.run('JSON.stringify(buildExam("es").map(q=>q.sec))'));
  assert.equal(secs.length, 20);
  for (const sec of ['مفردات','قواعد','تصريف أفعال','استماع','قراءة'])
    assert.ok(secs.includes(sec), sec);
  a.run('skillState().tab="exam"; render(false);');
  assert.match(a.app.innerHTML, /اختبار تراكمي/);
  a.click({ '[data-skill-exam-start]': a.btn({ 'data-skill-exam-start': '1' }) });
  assert.equal(a.run('skillState().exam.qs.length'), 20);
  for (let i = 0; i < 20; i++) {
    const ans = a.run('skillState().exam.qs[skillState().exam.idx].answer');
    a.click({ '[data-skill-exam-answer]': a.btn({ 'data-skill-exam-answer': String(ans) }) });
    a.click({ '[data-skill-exam-next]': a.btn({ 'data-skill-exam-next': '1' }) });
  }
  assert.equal(a.run('skillState().exam.done'), true);
  assert.equal(a.run('skillState().exam.score'), 20);
  assert.equal(a.run('progress.exam.attempts'), 1);
  assert.equal(a.run('progress.exam.best'), 20);
  assert.match(a.app.innerHTML, /نتيجتك: 20 \/ 20/);
  // progress validator + merge keep skills/exam, clamp bad numbers
  const cleaned = JSON.parse(a.run('JSON.stringify(cleanProgressData({lessons:{},known:{},skills:{speaking:{"sp-yourself":true,"Bad ID":true},writing:{},reading:{"rd-menu":3,"rd-x":99}},exam:{attempts:2,best:25,last:18,total:20}},false))'));
  assert.deepEqual(cleaned.skills.speaking, { 'sp-yourself': true });
  assert.deepEqual(cleaned.skills.reading, { 'rd-menu': 3 });
  assert.equal(cleaned.exam.best, 20);
  const merged = JSON.parse(a.run('JSON.stringify(mergeProgress({skills:{speaking:{"sp-family":true},writing:{},reading:{"rd-menu":2}},exam:{attempts:1,best:12,last:12,total:20,updatedAt:"2026-12-20"}},{skills:{speaking:{},writing:{"wr-intro":true},reading:{"rd-menu":3}},exam:{attempts:3,best:17,last:15,total:20,updatedAt:"2026-12-22"}}))'));
  assert.equal(merged.skills.speaking['sp-family'], true);
  assert.equal(merged.skills.writing['wr-intro'], true);
  assert.equal(merged.skills.reading['rd-menu'], 3);
  assert.equal(merged.exam.attempts, 3);
  assert.equal(merged.exam.best, 17);
  assert.equal(merged.exam.last, 15);
  // English UI for the whole section
  a.run('setUILang("en"); view={name:"extra",track:"es",mode:"skills"}; initExtra("es","skills"); render(false);');
  assert.match(a.app.innerHTML, /Talk about yourself/);
  assert.match(a.app.innerHTML, /Cumulative test/);
  a.run('skillState().tab="read"; render(false);');
  assert.match(a.app.innerHTML, /Library notice/);
  assert.match(a.app.innerHTML, /Glossary/);
  a.run('skillState().tab="exam"; skillState().exam=null; render(false);');
  assert.match(a.app.innerHTML, /Cumulative A1 test/);
  const enSecs = JSON.parse(a.run('JSON.stringify(buildExam("es").map(q=>q.sec))'));
  for (const sec of ['Vocabulary','Grammar','Verb conjugation','Listening','Reading'])
    assert.ok(enSecs.includes(sec), sec);
});

test('v11 vocabulary expansion: 12 new lessons, no duplicate headwords, exam pool', () => {
  const a = loadApp();
  const lessons = JSON.parse(a.run('JSON.stringify(TRACKS[0].lessons)'));
  assert.equal(lessons.length, 41);
  const fresh = lessons.slice(29);
  assert.deepEqual(fresh.map(l => l.id), Array.from({length:12},(_,i)=>'es-'+(30+i)));
  for (const l of fresh) {
    assert.equal(l.vocab.length, 8, l.id);
    assert.equal(l.phrases.length, 2, l.id);
    assert.equal(l.quiz.length, 5, l.id);
    for (const c of [...l.vocab, ...l.phrases]) {
      assert.ok(c.target && c.pron && c.meaning, c.id);
      assert.ok(c.audioNo >= 291 && c.audioNo <= 410, c.id);
    }
    for (const q of l.quiz) assert.equal(q.options.length, 4, l.id);
  }
  const norm = s => s.toLowerCase().replace(/[^a-záéíóúñü ]/g,'').trim();
  const heads = lessons.flatMap(l => [...l.vocab, ...l.phrases].map(c => norm(c.target)));
  // two pre-existing justified repeats: mañana (es-7/es-21) and the age
  // question repeated in the es-29 performance review.
  assert.equal(heads.length - new Set(heads).size, 2, 'duplicate Spanish headwords');
  assert.equal(a.run('allCards(TRACKS[0]).length'), 410);
  assert.match(html, /hala-app-v14/);
  assert.match(html, /111-410/);
  const audioDoc = fs.readFileSync(path.join(root, 'AUDIO-SOURCES.md'), 'utf8');
  assert.match(audioDoc, /es-111–es-410 \(lessons es-12–es-41\)/);
});

test('v12 Rashid fixes: gustar logic, listening, mic toggle, learnerSpeaker, ayer/perfecto, P2s', () => {
  const a = loadApp();
  // gustar trainer: indirect pronoun or gusta/gustan agreement, never subject conjugation
  for (let i = 0; i < 60; i++) {
    const q = JSON.parse(a.run('JSON.stringify(makeVerbQuestion("es","gustar"))'));
    assert.ok(q.prompt.includes('___'), q.prompt);
    assert.ok(['me','te','le','nos','os','les','gusta','gustan','encanta','encantan','duele','duelen'].includes(q.answer), q.answer);
    assert.ok(q.options.includes(q.answer));
    assert.doesNotMatch(q.prompt, /conjugate|صرّف/);
  }
  // every dialogue has an explicit learner with lines (role-play never 0/0)
  const dlgs = JSON.parse(a.run('JSON.stringify(EXTRA.es.dialogues.map(d=>({id:d.id,who:d.learnerSpeaker,n:d.lines.filter(ln=>isLearnerLine(d,ln)).length})))'));
  assert.equal(dlgs.length, 24);
  for (const d of dlgs) { assert.ok(d.who, d.id); assert.ok(d.n >= 2, d.id + ' learner lines ' + d.n); }
  // listening: answerable + neutral + non-revealing TF
  const lis = JSON.parse(a.run('JSON.stringify(EXTRA.es.listening)'));
  assert.equal(lis[17][0], 'Sara prepara la cena.');
  assert.match(lis[5][1], /الشخص منين/);
  assert.equal(lis[7][5], 1); assert.match(lis[7][1], /تلاتة/);
  assert.equal(lis[14][5], 1); assert.match(lis[14][1], /مشمس/);
  // ayer never with pretérito perfecto in models
  for (const bad of ['Ayer me he','Ayer he ','Ayer hemos']) assert.ok(!html.includes(bad), bad);
  assert.match(html, /Hoy hemos visitado la Alhambra/);
  // P2s
  assert.match(html, /Biblioteca Municipal\\nAbierta de lunes/);
  assert.match(html, /Cerrada los domingos/);
  assert.match(html, /mi número empieza por seis, uno, dos/);
  assert.match(html, /Mi número de teléfono es: seis, uno, dos, tres, cuatro, cinco, seis, siete, ocho/);
  assert.doesNotMatch(html, /تجاهل الهمزات/);
  assert.match(html, /تجاهل علامات النبر/);
  a.run('view={name:"extra",track:"es",mode:"listenlab"}; initExtra("es","listenlab");');
  assert.equal(a.run('extraState.dictAccents'), false, 'exact dictation correction by default');
  // free-speech mic is a start/stop toggle with visible state
  const b = loadApp({ seed: { 'hala-settings-v1': JSON.stringify({ micConsent: true }) } });
  b.run('window.__sr=[]; window.SpeechRecognition=function(){window.__sr.push(this);this.started=0;this.stopped=0;};' +
        'window.SpeechRecognition.prototype.start=function(){this.started++;};' +
        'window.SpeechRecognition.prototype.stop=function(){this.stopped++; if(this.onend)this.onend();};');
  b.run('window.__btn={classList:{toggle(c,on){this._r=on;}},setAttribute(k,v){this[k]=v;},style:{},textContent:"🎙️"};');
  b.run('startFreeSpeech("a1-transcript", window.__btn);');
  assert.equal(b.run('window.__sr.length'), 1);
  assert.equal(b.run('window.__sr[0].started'), 1);
  assert.equal(b.run('window.__btn.textContent'), '⏹️');
  assert.equal(b.run('window.__btn["aria-pressed"]'), 'true');
  b.run('startFreeSpeech("a1-transcript", window.__btn);');
  assert.equal(b.run('window.__sr.length'), 1, 'second press must not start a new session');
  assert.equal(b.run('window.__sr[0].stopped'), 1, 'second press stops');
  assert.equal(b.run('activeRecognition'), null);
  assert.equal(b.run('window.__btn.textContent'), '🎙️');
});

test('v13 slow playback: 0.6x actually applied to recordings and TTS, survives rate reset', async () => {
  assert.doesNotMatch(html, /0\.75×/);
  assert.match(html, /بطيء 0\.6×/);
  const a = loadApp();
  assert.equal(a.run('SLOW_RATE'), 0.6);
  // Recording: capture the Audio element; simulate an Android webview
  // resetting playbackRate to 1 on metadata load, then fire the handler.
  a.run('window.__audios=[]; Audio=class{constructor(src){this.src=src;this.handlers={};window.__audios.push(this);}' +
        'addEventListener(t,fn){(this.handlers[t]||=[]).push(fn);}' +
        'play(){this.playedRate=this.playbackRate;return Promise.resolve();} pause(){}};');
  a.run('playRecording("data:audio/mpeg;base64,AAAA", SLOW_RATE, function(){}, function(){});');
  await tick(); await tick();
  assert.ok(a.run('window.__audios.length') >= 1, 'audio element created');
  assert.equal(a.run('window.__audios[0].playbackRate'), 0.6);
  assert.equal(a.run('window.__audios[0].defaultPlaybackRate'), 0.6);
  assert.equal(a.run('window.__audios[0].playedRate'), 0.6, 'rate applied at play time');
  a.run('window.__audios[0].playbackRate=1; window.__audios[0].handlers.loadedmetadata.forEach(f=>f());');
  assert.equal(a.run('window.__audios[0].playbackRate'), 0.6, 'rate re-applied after reset');
  // TTS: utterance.rate must be the slow rate, distinct from normal 0.92.
  a.run('window.__utts=[]; SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};' +
        'window.speechSynthesis={getVoices:()=>[({lang:"es-ES"})],addEventListener(){},removeEventListener(){},cancel(){},resume(){},speak(u){window.__utts.push(u);}};');
  a.run('speakText("Hola", "es-ES", SLOW_RATE, function(){});');
  assert.equal(a.run('window.__utts.length'), 1);
  assert.equal(a.run('window.__utts[0].rate'), 0.6);
});

test('v14 install: prompt captured early in head, one-tap native prompt', () => {
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(head, /__halaInstallPrompt/, 'early capture in head');
  assert.match(head, /beforeinstallprompt/, 'head listens before body parses');
  assert.ok(head.indexOf('__halaInstallPrompt') < html.indexOf('id="install-app-btn"'),
    'capture registered before install button exists');
  assert.match(html, /deferredPrompt = window\.__halaInstallPrompt \|\| null/);
  assert.match(html, /hala-install-available/);
  assert.match(html, /getInstalledRelatedApps/, 'already-installed detection');
  assert.match(html, /promptEvent\.prompt\(\)/, 'button triggers native prompt');
  assert.match(html, /كروم لسه ما عرضش نافذة التثبيت المباشرة/, 'clearer fallback wording');
});
