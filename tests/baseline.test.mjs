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
