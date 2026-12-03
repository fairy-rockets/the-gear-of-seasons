// 未保存入力の離脱確認を、実際の editor bundle と Chromium で確かめる。
// API はこのページ内だけで置き換えるので、開発・本番のデータには書き込まない。
// 先に compose.dev.yml の app-dev で client を build する。
// docker run --rm -v "$PWD:/app:ro" gears-shot node /app/tools/preview/editor-unsaved.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import puppeteer from '/shot/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';

const bundle = await readFile('/app/client/dist/ura/editor.js', 'utf8');
const date = '2026/10/31 12:00:00';
const id = '0123456789abcdef0123456789abcdef';
const media = `<img data-entity="${id}" data-type="image">`;
const html = `<!doctype html><meta charset="utf-8"><div class="editor-wrapper">
<input id="title" value="タイトル"><div><input id="date" value="${date}">
<div id="subject-month-day-menu" hidden><input id="subject-month-day"></div></div>
<select id="author"><option>宵宮ナギ</option><option>甚三紅もみじ</option></select>
<select id="status"><option>draft</option><option>published</option></select>
<select id="tier"><option>normal</option><option>favorite</option></select>
<input id="series" value="a, b">
<textarea id="text">本文</textarea><textarea id="intent"></textarea><button id="save">SAVE</button><button id="delete">DEL</button>
<button id="upload">UPLOAD</button></div><div id="preview"></div><a id="leave" href="/other">移動</a>
<script src="/js/editor.js"></script>`;
const empty = { methods: null, materials: null, subject: null, alt: null, description: null, tags: null, palette: null,
  characters: null, note: null, humanVerified: false };
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
let previewBody = media;
const internalLoads = { '/fixture-video': 0, '/fixture-audio': 0 };
let pending = null;
let hold = false;
let fail = false;
let saves = 0;
let deletes = 0;
let lastDelete = null;
let lastSave = null;
let lastAnnotation = null;
let annotationFixture = empty;
let draftAvailable = false;
let draftJob = null;
let rejectDraftStart = false;
let lastDraftRequest = null;
page.on('pageerror', error => { throw error; });
await page.setRequestInterception(true);
page.on('request', async request => {
  const path = new URL(request.url()).pathname;
  if (path === '/js/editor.js') {
    return request.respond({ contentType: 'application/javascript', body: bundle });
  }
  if (Object.hasOwn(internalLoads, path)) {
    internalLoads[path]++;
    return request.respond({ status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  if (path === '/preview') {
    assert.equal(Object.hasOwn(JSON.parse(request.postData()), 'subjectMonthDay'), false);
    return request.respond({ body: previewBody });
  }
  if (path.endsWith('/1f436.png')) return request.respond({ status: 404 });
  if (path.endsWith('/1f431.png')) return request.respond({ contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  if (path === '/annotations') return request.respond({ contentType: 'application/json',
    body: JSON.stringify({ entities: [{ entityID: id, type: 'image', annotation: annotationFixture, draftAvailable }] }) });
  if (path === '/annotation-draft') {
    lastDraftRequest = JSON.parse(request.postData());
    return request.respond({ status: rejectDraftStart ? 409 : 202, contentType: 'application/json',
      body: JSON.stringify(rejectDraftStart ? { message: '生成中です' } : { jobID: 'job' }) });
  }
  if (path === '/annotation-draft/job') return request.respond({ contentType: 'application/json',
    body: JSON.stringify(draftJob) });
  if (['/save', '/annotation', '/delete'].includes(path)) {
    const req = JSON.parse(request.postData());
    if (path === '/save') saves++;
    if (path === '/delete') { deletes++; lastDelete = req; }
    if (path === '/save') lastSave = req;
    if (path === '/annotation') lastAnnotation = req;
    const body = path === '/save' ? { date: req.date ?? date, status: req.status,
      path: '/edit', body: media }
      : path === '/delete' ? { year: '2026' } : {};
    const respond = () => request.respond({ status: fail ? 500 : 200,
      contentType: 'application/json', body: JSON.stringify(body) });
    if (hold) { pending = respond; return; }
    return respond();
  }
  return request.respond({ contentType: 'text/html', body: path === '/edit' ? html : '一覧' });
});
const dirty = () => page.evaluate(() => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
});
const input = (selector, value, event = 'input') => page.$eval(selector, (el, value, event) => {
  el.value = value;
  el.dispatchEvent(new Event(event, { bubbles: true }));
}, value, event);
const wait = predicate => page.waitForFunction(predicate);
const idle = () => wait(() => !document.querySelector('#delete').disabled);
const open = async () => {
  await page.goto('http://editor.test/edit', { waitUntil: 'load' });
  await page.click('#title'); // beforeunload の確認に必要なユーザー操作
  await page.waitForSelector('.annotation-mark');
};
const annotation = () => page.click('.annotation-mark');
const annotationInput = async value => {
  const selector = await page.evaluate(() => {
    const label = [...document.querySelectorAll('.annotation-field')]
      .find(el => el.querySelector('.annotation-label').textContent === 'alt');
    label.querySelector('textarea').id = 'annotation-alt';
    return '#annotation-alt';
  });
  await input(selector, value);
};
const release = async () => { const respond = pending; pending = null; await respond(); hold = false; };
const waitPending = async () => {
  for (let i = 0; i < 100 && pending === null; i++) await new Promise(r => setTimeout(r, 20));
  assert.ok(pending, 'request is pending');
};
try {
  await open();
  assert.equal(await dirty(), false, 'initial load is clean');
  for (const [selector, changed, original, event] of [
    ['#title', '編集', 'タイトル', 'input'], ['#text', '変更', '本文', 'input'],
    ['#date', '2027/01/01 00:00:00', date, 'input'], ['#subject-month-day', '8/15', '', 'input'],
    ['#author', '甚三紅もみじ', '宵宮ナギ', 'change'], ['#status', 'published', 'draft', 'change'],
    ['#tier', 'favorite', 'normal', 'change'], ['#series', 'a,b', 'a, b', 'input'],
    ['#intent', 'ねらい', '', 'input'],
  ]) {
    await input(selector, changed, event);
    assert.equal(await dirty(), true, `${selector} protects raw changes`);
    await input(selector, original, event);
    assert.equal(await dirty(), false, `${selector} reverting clears changes`);
  }
  console.log('ok: initial load, every moment field, raw series and reverting');

  await input('#title', '保存');
  let nativeDialogs = 0;
  const dismissUnload = async dialog => {
    assert.equal(dialog.type(), 'beforeunload'); nativeDialogs++; await dialog.dismiss();
  };
  page.on('dialog', dismissUnload);
  await page.reload({ waitUntil: 'load', timeout: 2000 }).catch(() => {});
  await page.click('#leave');
  const closing = new Promise(resolve => page.once('dialog', resolve));
  await page.close({ runBeforeUnload: true });
  await closing;
  assert.equal(nativeDialogs, 3, 'native reload, navigation and tab close dialogs');
  assert.equal(await page.$eval('#title', el => el.value), '保存');
  page.off('dialog', dismissUnload);
  await page.click('#save'); await idle();
  assert.equal(await dirty(), false, 'successful SAVE is clean');
  assert.equal(lastSave.intent, null, 'empty intent is sent as null');
  assert.equal(lastSave.subjectMonthDay, null, 'empty subject month and day is sent as null');
  console.log('ok: native reload/navigation/tab close confirmation and successful SAVE');

  const menuHidden = () => page.$eval('#subject-month-day-menu', el => el.hidden);
  await page.click('#title');
  assert.equal(await menuHidden(), true);
  await page.keyboard.press('Tab');
  assert.equal(await menuHidden(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'date');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'subject-month-day');
  await page.type('#subject-month-day', '8/15');
  assert.equal(await dirty(), true);
  await page.keyboard.press('Escape');
  assert.equal(await menuHidden(), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'date');
  await page.click('#date');
  assert.equal(await menuHidden(), false);
  assert.equal(await page.$eval('#subject-month-day', el => el.value), '8/15');
  await page.click('#text');
  assert.equal(await menuHidden(), true);
  await page.click('#save'); await idle();
  assert.equal(lastSave.subjectMonthDay, '08-15');
  assert.equal(lastSave.date, date);
  assert.equal(await dirty(), false);
  console.log('ok: subject month and day popover and SAVE');

  hold = true;
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  await waitPending(); assert.equal(await dirty(), true, 'clean SAVE pending is protected');
  await release(); await idle(); assert.equal(await dirty(), false);

  fail = true;
  await input('#title', '失敗'); await page.click('#save'); await idle();
  assert.equal(await dirty(), true, 'failed SAVE stays dirty'); fail = false;
  hold = true; await page.click('#save'); await waitPending();
  assert.equal(await dirty(), true, 'SAVE pending is protected');
  await input('#title', '保存');
  assert.equal(await dirty(), true, 'pending SAVE protects even reverted inputs');
  const count = saves;
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  await input('#title', '保存中の編集');
  await input('#date', '2027/01/01 00:00:00'); await input('#status', 'published', 'change');
  await input('#subject-month-day', '');
  await release(); await idle();
  assert.equal(saves, count, 'duplicate SAVE is ignored');
  assert.equal(await page.$eval('#date', el => el.value), '2027/01/01 00:00:00');
  assert.equal(await page.$eval('#status', el => el.value), 'published');
  assert.equal(await dirty(), true, 'edits during SAVE survive');
  await page.click('#save'); await idle(); assert.equal(await dirty(), false);
  assert.equal(lastSave.subjectMonthDay, null, 'clearing the subject month and day restores automatic placement');
  await input('#intent', 'ねらい\n二行目'); assert.equal(await dirty(), true, 'intent protects changes');
  await page.click('#save'); await idle();
  assert.equal(lastSave.intent, 'ねらい\n二行目'); assert.equal(await dirty(), false);
  console.log('ok: failed/pending SAVE, duplicate SAVE, edits during SAVE and intent');

  await annotation(); await page.waitForSelector('.annotation-form input');
  assert.equal(await dirty(), false, 'opening annotation is clean');
  assert.equal(await page.$('.annotation-generation'), null, 'draft controls follow server availability');
  await annotationInput('注釈'); assert.equal(await dirty(), true);
  await input('#title', 'moment も編集');
  // moment SAVE は、開いている注釈を保存しない。
  await page.$eval('#save', el => el.click()); await idle();
  assert.equal(await dirty(), true, 'moment SAVE keeps unsaved annotation');
  fail = true; await page.click('.annotation-save'); await idle();
  assert.equal(await dirty(), true, 'failed annotation save stays dirty'); fail = false;
  hold = true; await page.click('.annotation-save'); await waitPending();
  assert.equal(await dirty(), true, 'annotation request protects navigation');
  await annotationInput('通信中に変更'); await release(); await idle();
  assert.equal(await dirty(), true, 'annotation edits during save survive');
  assert.equal(await page.$eval('.annotation-status', el => el.textContent), '保存していない入力があります',
    'annotation edits during save retain the unsaved status');
  await page.click('.annotation-save'); await idle(); assert.equal(await dirty(), false);
  // 欄はすべて human_verified の枠の中に kAnnotationFields の順で並び、human_verified は最後。
  assert.deepEqual(await page.$$eval('.annotation-draft .annotation-field > .annotation-label', els => els.map(el => el.textContent)),
    ['methods', 'materials', 'subject', 'alt', 'description', 'tags', 'palette', 'characters', 'note', 'human_verified']);
  assert.equal(await page.$eval('.annotation-draft', el => el.classList.contains('annotation-unverified')), true);
  // methods は値ごとのチェックで、kAnnotationMethods の順に送る。draw が無い間、空の materials の欄は無効。
  const fieldset = () => page.$eval('.annotation-fieldset', el => ({ disabled: el.disabled,
    warning: !el.querySelector('.annotation-warning').hidden }));
  const method = v => page.click(`.annotation-set input[value="${v}"]`);
  assert.deepEqual(await fieldset(), { disabled: true, warning: false }, 'materials is disabled without draw');
  await method('generate'); await method('draw');
  assert.deepEqual(await fieldset(), { disabled: false, warning: false }, 'draw enables materials');
  await page.click('.annotation-save'); await idle();
  assert.deepEqual(lastAnnotation.annotation.methods, ['draw', 'generate'], 'methods are sent in kAnnotationMethods order');
  // materials の候補のボタンは、押すと欄に足し、もう一度押すと外す。候補に無い値も欄に書ける。
  const materials = () => page.evaluate(() => [...document.querySelectorAll('.annotation-field')]
    .find(el => el.querySelector('.annotation-label').textContent === 'materials')
    .querySelector('input[type="text"]').value);
  const suggestion = v => page.click(`.annotation-suggestions button[value="${v}"]`);
  await suggestion('pencil'); await suggestion('digital');
  assert.equal(await materials(), 'pencil, digital');
  assert.equal(await page.$eval('.annotation-suggestions button[value="pencil"]', el => el.getAttribute('aria-pressed')), 'true');
  await suggestion('pencil');
  assert.equal(await materials(), 'digital');
  assert.equal(await dirty(), true, 'suggestion buttons mark the annotation dirty');
  await page.click('.annotation-save'); await idle();
  assert.deepEqual(lastAnnotation.annotation.materials, ['digital']);
  assert.equal(await dirty(), false);
  // 「なし」から足して外すと「なし」（[]）に戻り、欄が空から足して外すと未入力（null）に戻る。重なった値はまとめて外す。
  await page.evaluate(() => {
    const check = [...document.querySelectorAll('.annotation-field')]
      .find(el => el.querySelector('.annotation-label').textContent === 'materials')
      .querySelector('input[type="checkbox"]');
    check.click();
  });
  await suggestion('pastel'); assert.equal(await materials(), 'pastel');
  await suggestion('pastel');
  await page.click('.annotation-save'); await idle();
  assert.deepEqual(lastAnnotation.annotation.materials, [], 'removing back to empty keeps []');
  await page.evaluate(() => {
    const field = [...document.querySelectorAll('.annotation-field')]
      .find(el => el.querySelector('.annotation-label').textContent === 'materials');
    field.querySelector('input[type="checkbox"]').click();
    const text = field.querySelector('input[type="text"]');
    text.value = 'pencil, pencil';
    text.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await suggestion('pencil');
  await page.click('.annotation-save'); await idle();
  assert.equal(lastAnnotation.annotation.materials, null, 'removing typed values back to empty is null');
  // 値のある materials は、draw を外しても無効にせず（空にできるように）、保存できないことを出す。
  await suggestion('pastel'); await method('draw');
  assert.deepEqual(await fieldset(), { disabled: false, warning: true }, 'filled materials without draw warns');
  await suggestion('pastel');
  assert.deepEqual(await fieldset(), { disabled: true, warning: false }, 'emptied materials without draw is disabled');
  await method('generate');
  await page.click('.annotation-save'); await idle();
  assert.equal(lastAnnotation.annotation.methods, null, 'no checked methods is null');
  await annotationInput('一時変更'); await annotationInput('通信中に変更');
  assert.equal(await dirty(), false, 'annotation revert is clean');
  await input('#title', 'moment だけ未保存');
  await page.click('.annotation-save'); await idle(); assert.equal(await dirty(), true);
  await page.click('.annotation-close');
  console.log('ok: independent saves, failed/pending annotation save, methods, materials suggestions, edits and revert');

  let confirmed = '';
  page.once('dialog', async dialog => { confirmed = dialog.message(); await dialog.dismiss(); });
  await page.click('#delete'); assert.equal(deletes, 0); assert.match(confirmed, /保存していない/);
  await input('#date', '2030/01/01 00:00:00');
  fail = true;
  page.once('dialog', dialog => dialog.accept()); await page.click('#delete'); await idle();
  assert.equal(lastDelete.date, '2027/01/01 00:00:00', 'DELETE uses saved identity');
  assert.equal(await dirty(), true, 'failed DELETE retains dirty inputs'); fail = false;
  hold = true;
  page.once('dialog', dialog => dialog.accept()); await page.click('#delete'); await waitPending();
  assert.equal(await dirty(), true, 'DELETE pending is protected');
  let extraDialogs = 0;
  page.on('dialog', async dialog => { extraDialogs++; await dialog.dismiss(); });
  await release(); await page.waitForFunction(() => location.pathname === '/moments/');
  assert.equal(extraDialogs, 0, 'successful DELETE redirects without another dialog');
  console.log('ok: DELETE cancel/failure/pending, saved identity and intentional redirect');

  draftAvailable = true;
  annotationFixture = { ...empty, methods: ['capture'], subject: '', tags: [], characters: ['既存'], note: '消す補足' };
  await open();
  await input('#title', '編集した題');
  await input('#text', '編集した本文');
  await annotation(); await page.waitForSelector('.annotation-generation');
  const start = '.annotation-generate';
  assert.equal(await page.$eval(start, el => el.disabled), true, 'generation requires explicit media kind');
  await page.select('.annotation-generation select', 'drawing');
  assert.equal(await page.$eval('.annotation-generation input', el => el.disabled), true, 'drawing does not use a location');
  await page.select('.annotation-generation select', 'camera');
  assert.equal(await page.$eval('.annotation-generation input', el => el.disabled), false);
  await input('.annotation-generation input', ' 京都 ');
  await input('.annotation-generation textarea', ' 作者の補足 ');
  await annotationInput('手入力の alt');
  await input('.annotation-draft textarea[rows="3"]', '');
  const verify = '.annotation-draft label.annotation-field > input[type="checkbox"]';
  await page.click(verify);
  assert.equal(await page.$eval(start, el => el.disabled), true, 'checking human_verified disables generation before save');
  await page.click(verify);

  rejectDraftStart = true;
  await page.click(start);
  await wait(() => document.querySelector('.toast')?.textContent.includes('生成中です'));
  await idle();
  assert.deepEqual(lastDraftRequest,
    { entityID: id, kind: 'camera', title: '編集した題', body: '編集した本文', place: '京都', note: '作者の補足' });
  assert.equal(await page.$eval('.annotation-form', el => el.inert), false, 'failed start unlocks form');
  assert.equal(await page.$eval('#annotation-alt', el => el.value), '手入力の alt');
  rejectDraftStart = false;
  await page.select('.annotation-generation select', 'drawing');
  draftJob = { status: 'pending' };
  const firstPoll = page.waitForResponse(response => new URL(response.url()).pathname === '/annotation-draft/job');
  await page.click(start); await firstPoll;
  assert.deepEqual(lastDraftRequest,
    { entityID: id, kind: 'drawing', title: '編集した題', body: '編集した本文', note: '作者の補足' });
  assert.equal(await dirty(), true, 'generation protects navigation');
  assert.deepEqual(await page.evaluate(() => ({
    form: document.querySelector('.annotation-form').inert,
    save: document.querySelector('.annotation-save').disabled,
    close: document.querySelector('.annotation-close').disabled,
    momentSave: document.querySelector('#save').disabled,
    momentDelete: document.querySelector('#delete').disabled,
    status: document.querySelector('.annotation-status').textContent,
    start: document.querySelector('.annotation-generate').textContent,
  })), { form: true, save: true, close: true, momentSave: true, momentDelete: true, status: '下書きを生成中…', start: '生成中…' });
  lastAnnotation = null;
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  await annotation();
  assert.ok(await page.$('.annotation-drawer:not([hidden])'), 'switching annotations while generating is ignored');
  draftJob = { status: 'complete', draft: { methods: ['draw'], materials: ['pencil'], subject: '候補の題材',
    alt: '候補の alt', description: '候補の説明', tags: ['候補'], palette: 'color', note: '候補の補足' } };
  await wait(() => document.querySelector('.annotation-status').textContent.includes('下書きを入力しました'));
  assert.equal(lastAnnotation, null, 'draft and Ctrl+S during generation do not write an annotation');
  assert.equal(await dirty(), true, 'completed draft stays unsaved');
  await page.click('.annotation-save'); await idle();
  assert.deepEqual(lastAnnotation.annotation, { ...annotationFixture, alt: '手入力の alt', description: '候補の説明',
    palette: 'color', note: null }, 'draft fills untouched null fields and respects effective methods');
  await page.click(verify);
  await page.click('.annotation-save'); await idle();
  assert.equal(await page.$eval('.annotation-generation', el => el.hidden), true, 'saved verification hides generation');
  await page.click(verify);
  assert.equal(await page.$eval('.annotation-generation', el => el.hidden), true, 'unsaved unchecking keeps generation hidden');
  await page.click('.annotation-save'); await idle();
  assert.equal(await page.$eval('.annotation-generation', el => el.hidden), false, 'saving as unverified enables generation');
  console.log('ok: draft availability, context snapshot, busy rejection and retry, lock, merge and explicit save');

  const frame = entity => `<iframe data-entity="${entity}" data-type="video" srcdoc="player"></iframe>`;
  const other = 'f'.repeat(32);
  const states = () => page.$$eval('#preview iframe', frames => frames.map(f => f.contentWindow.marker ?? null));
  const render = async (label, frames) => {
    previewBody = `<p class="revision" data-label="${label}">${label} 🐱</p>${frames}${media}`;
    await input('#text', label);
    await page.waitForFunction(label =>
      document.querySelector('#preview .revision')?.dataset.label === label &&
      [...document.querySelectorAll('#preview iframe')].every(f => f.contentDocument?.body?.textContent === 'player'),
    {}, label);
  };
  const a = frame('a'.repeat(32));
  const b = frame(other);
  await render('初期', a + a + b);
  await page.$$eval('#preview iframe', frames => frames.forEach((f, i) => { f.contentWindow.marker = i; }));
  await render('前の文章を編集', a + a + b);
  assert.deepEqual(await states(), [0, 1, 2]);
  await render('ギャラリーとキャプション', `<div class="media-gallery"><div><figure>${b}<figcaption>B</figcaption></figure></div></div>${a}${a}`);
  assert.deepEqual(await states(), [2, 0, 1]);
  await render('元の並び', a + a + b);
  assert.deepEqual(await states(), [0, 1, 2]);
  await render('重複を減らす', a + b);
  assert.deepEqual(await states(), [null, 2]);
  await render('重複を増やす', a + a + b);
  assert.deepEqual(await states(), [null, null, 2]);
  assert.equal(await page.$$eval('#preview .annotation-mark', marks => marks.length), 4);
  assert.equal(await page.$eval('#preview .revision img.emoji', emoji => emoji.alt), '🐱');
  const internal = `<video preload="metadata" data-entity="${'c'.repeat(32)}" data-type="video">
    <source type="video/webm" src="/fixture-video"></video>
    <audio controls src="/fixture-audio" data-entity="${'d'.repeat(32)}" data-type="audio"></audio>`;
  await render('内部メディアを追加', internal);
  await page.waitForNetworkIdle();
  assert.deepEqual(internalLoads, { '/fixture-video': 1, '/fixture-audio': 1 }, 'only displayed media load');
  await render('内部メディアの前の文章を編集', internal);
  await page.waitForNetworkIdle();
  assert.deepEqual(internalLoads, { '/fixture-video': 1, '/fixture-audio': 1 }, 'editing keeps both media requests unchanged');
  await render('絵文字画像の取得失敗 🐶', internal);
  await page.waitForNetworkIdle();
  assert.equal(await page.$eval('#preview .revision', p => p.textContent.includes('🐶')), true,
    'failed emoji image falls back to Unicode text');
  console.log('ok: preview iframe state across edits, moves, gallery/caption, duplicate counts, marks and emoji');

} finally {
  await browser.close();
}
