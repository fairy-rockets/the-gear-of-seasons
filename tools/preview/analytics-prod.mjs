// 本番の hexe.net で、gtag.js が GA4 に実際に送るもの(/g/collect)を、omote が dataLayer に積んだイベントと突き合わせる。
// 運営者の印の Cookie(gear_internal=1)を付けて開くので、送ったイベントには traffic_type と debug_mode が付き、
// デベロッパー トラフィックのデータフィルタでレポートからは外れ、DebugView には出る。
// 本物の GA にイベントを送るので、本番に出した後の確認にだけ使う。手順は README.md。
// docker run --rm -v "$PWD:/app:ro" gears-shot node /app/tools/preview/analytics-prod.mjs [シナリオ名…]
import puppeteer from '/shot/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';

const kOrigin = 'https://hexe.net';
// 本番の moment。消えたり中身が変わったりしたら、同じ種類のものに差し替える。
const kVideoMoment = '/2023/03/26/14:25:55/'; // 本文の動画(1.92 秒の loop)
const kAudioMoment = '/2021/06/01/17:27:27/'; // 本文の音声(68 秒。8 倍速で最後まで再生する)
const kYouTubeMoment = '/2026/12/01/13:49:25/'; // YouTube の埋め込み(31 秒)
const kOutboundMoment = '/2024/11/14/13:18:23/'; // 本文に外のサイトへのリンクがある
// 外のサイトから来たことにする参照元(このブラウザで Referer として送るだけで、そのサイトには何も送らない)。
const kExternalReferrer = 'https://example.com/';
// 隠してから閉じるまで待つ時間。gtag.js はイベントをまとめて送るので、短いと最後のイベントが送られる前に閉じる。
const kFlushMs = 12000;
// omote のイベントのほかに送られてよいもの(GA 自身が送る): 拡張計測の離脱クリックと、user_engagement。
const isGAEvent = s => (s.en === 'click' && s['ep.outbound'] === 'true') || s.en === 'user_engagement';

const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
// HeadlessChrome を名乗ると GA4 はボットとして捨て、DebugView にも出ない。
const kUserAgent = (await browser.userAgent()).replace('HeadlessChrome', 'Chrome');

const settle = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;

// シナリオごとの、突き合わせのほかの確かめ。
function expect(ok, message) {
  if (!ok) {
    failures++;
    console.log(`  ✗ ${message}`);
  }
}
const sentNamed = (page, name) => page.sent.filter(s => s.en === name);

// /g/collect の 1 リクエストを、イベントごとのパラメータにする。URL のパラメータは共通で、本文の各行が 1 イベント。
// 本文があるときは URL がイベントのパラメータを持たない形しか知らないので、それ以外は例外にする
// (URL のパラメータで、本文の行に欠けたものを覆い隠さないため)。
function decodeCollect(url, body) {
  const shared = Object.fromEntries(new URL(url).searchParams);
  const lines = body ? body.split('\r\n').filter(Boolean) : [''];
  if (body && Object.keys(shared).some(k => k === 'en' || /^epn?\./.test(k))) {
    throw new Error(`本文があるのに URL にイベントのパラメータがある: ${url}`);
  }
  return lines.map(line => ({ ...shared, ...Object.fromEntries(new URLSearchParams(line)) }));
}

// シナリオごとに新しいコンテキスト(Cookie を分ける)で開く。
async function openPage() {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setUserAgent(kUserAgent);
  await page.setViewport({ width: 844, height: 600 });
  await page.setCookie({ name: 'gear_internal', value: '1', domain: 'hexe.net', path: '/' });
  page.sent = [];
  page.problems = [];
  page.on('request', request => {
    if (/\/g\/collect\?/.test(request.url())) {
      try {
        page.sent.push(...decodeCollect(request.url(), request.postData() ?? ''));
      } catch (e) {
        page.problems.push(e.message);
      }
    }
  });
  page.on('pageerror', e => page.problems.push(`pageerror: ${e.message}`));
  // omote の bundle が出した console.warn だけを数える(Chromium が iframe の属性などについて出すものは数えない)。
  page.on('console', m => {
    if ((m.type() === 'warn' || m.type() === 'warning') && (m.location()?.url ?? '').includes('/js/main.js')) {
      page.problems.push(`console.warn: ${m.text()}`);
    }
  });
  return page;
}

// dataLayer のイベント(gtag('event') で積まれるのは omote のものだけ)を、そのとき gtag('set') で付いていた
// page_location と page_title とともに返す。
async function eventsAt(page) {
  return page.evaluate(() => {
    let at = null;
    let title = null;
    const list = [];
    for (const args of (window.dataLayer ?? []).map(a => Array.from(a))) {
      if (args[0] === 'set' && args[1] && 'page_location' in args[1]) {
        at = args[1].page_location;
        title = args[1].page_title;
      } else if (args[0] === 'event') {
        list.push({ name: args[1], params: args[2] ?? {}, at, title });
      }
    }
    return list;
  });
}

async function waitEvent(page, name, timeout = 30000) {
  await page.waitForFunction(n => (window.dataLayer ?? []).some(a => a[0] === 'event' && a[1] === n), { timeout }, name);
}

async function setHidden(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function hoverAt(page, x, y) {
  await page.mouse.move(x, y);
  try {
    await page.waitForSelector('.tooltip:not(.hidden)', { timeout: 300 });
  } catch {
    return null;
  }
  return page.$eval('.tooltip .moment-title', el => el.textContent);
}

// 歯車の上を格子状に探し、別々の moment の円を n 個見つける。
async function findDiscs(page, n) {
  const found = [];
  for (let y = 30; y < 600 && found.length < n; y += 50) {
    for (let x = 30; x < 844 && found.length < n; x += 50) {
      const title = await hoverAt(page, x, y);
      if (title !== null && !found.some(d => d.title === title)) found.push({ x, y, title });
    }
  }
  if (found.length < n) throw new Error(`歯車に moment が ${n} 個見つからない`);
  return found;
}

async function scrollToBottom(page) {
  for (const f of [0.3, 0.6, 1]) {
    await page.evaluate(f => {
      const c = document.querySelector('.content');
      c.scrollTop = (c.scrollHeight - c.clientHeight) * f;
    }, f);
    await settle(400);
  }
}

// 隠して最後のイベントを出させ、gtag.js が送り終えるのを待ってから、積まれたものと送られたものを比べる。
async function finish(page, label) {
  await setHidden(page);
  await settle(kFlushMs);
  const pushed = await eventsAt(page);
  await page.browserContext().close();
  report(label, pushed, page.sent, page.problems);
}

// 送られた 1 イベントが、積まれたイベントと合っているかを調べ、違うところを返す。
function compare(e, s) {
  const problems = [];
  for (const [k, v] of Object.entries(e.params)) {
    if (k === 'items') {
      const sentItems = Object.keys(s).filter(x => /^pr\d+$/.test(x)).map(x => s[x]);
      const missing = v.filter(i => !sentItems.some(si => si.startsWith(`id${i.item_id}~nm${i.item_name}`)));
      if (sentItems.length !== v.length || missing.length > 0) {
        problems.push(`items が ${v.length} 個のところ ${sentItems.length} 個、欠け ${missing.length} 個`);
      }
    } else if (k === 'page_title') {
      if (s.dt !== v) problems.push(`dt=${s.dt}(積んだのは ${v})`);
    } else if (k === 'page_location') {
      if (s.dl !== v) problems.push(`dl=${s.dl}(積んだのは ${v})`);
    } else if (k === 'page_referrer') {
      if (s.dr !== v) problems.push(`dr=${s.dr}(積んだのは ${v})`);
    } else if (typeof v === 'number') {
      if (Number(s[`epn.${k}`]) !== v) problems.push(`epn.${k}=${s[`epn.${k}`]}(積んだのは ${v})`);
    } else if (s[`ep.${k}`] !== String(v)) {
      problems.push(`ep.${k}=${s[`ep.${k}`]}(積んだのは ${v})`);
    }
  }
  // page_view 以外は、直前に gtag('set') した page_location と page_title で送られる。
  if (e.at !== null && !('page_location' in e.params) && s.dl !== e.at) problems.push(`dl=${s.dl}(set したのは ${e.at})`);
  if (e.title != null && !('page_title' in e.params) && s.dt !== e.title) problems.push(`dt=${s.dt}(set したのは ${e.title})`);
  return problems;
}

// 積まれたイベントと送られたイベントを、名前ごとに先頭から順に対応させる。
function report(label, pushed, sent, pageProblems) {
  console.log(`\n=== ${label}`);
  const omoteNames = new Set(pushed.map(e => e.name));
  const pool = sent.map(s => ({ ...s, used: false }));
  const fail = message => {
    failures++;
    console.log(`  ✗ ${message}`);
  };
  for (const e of pushed) {
    const s = pool.find(p => !p.used && p.en === e.name);
    if (s === undefined) {
      fail(`送られていない: ${e.name} ${JSON.stringify(e.params)}`);
      continue;
    }
    s.used = true;
    const problems = compare(e, s);
    const shown = Object.entries(s).filter(([k]) => /^(ep|epn)\./.test(k) || /^pr\d+$/.test(k))
      .map(([k, v]) => `${k}=${String(v).slice(0, 60)}`).join(' ');
    if (problems.length > 0) {
      fail(`${e.name}: ${problems.join(', ')}`);
    } else {
      console.log(`  ✓ ${e.name} ${shown}`);
    }
  }
  for (const s of sent) {
    // 運営者の印は、どのイベントにも付く(GA 自身のものにも)。
    if (s.tt !== 'internal' || s['ep.debug_mode'] !== 'true') {
      fail(`運営者の印が無い: ${s.en} tt=${s.tt} ep.debug_mode=${s['ep.debug_mode']}`);
    }
  }
  for (const s of pool.filter(p => !p.used)) {
    const params = Object.entries(s).filter(([k]) => /^(ep|epn)\./.test(k)).map(([k, v]) => `${k}=${v}`).join(' ');
    // omote と同じ名前のもの(拡張計測の page_view・scroll など)や、知らない名前のものは、二重に数えるおそれがある。
    if (omoteNames.has(s.en) || !isGAEvent(s)) {
      fail(`積んでいないのに送られた: ${s.en} ${params}`);
    } else {
      console.log(`  ・GA 自身: ${s.en} ${params}`);
    }
  }
  for (const p of pageProblems) fail(p);
}

// 本文の中で最初の、外のサイトへのリンクを押す(新しいタブで開かせ、このページは残す)。押したリンクを返す。
async function clickOutbound(page) {
  const linkSelector = '.content a[href^="http"]:not([href*="hexe.net"])';
  await page.waitForSelector(linkSelector);
  await settle(1000);
  const href = await page.$eval(linkSelector, a => {
    a.target = '_blank';
    return a.href;
  });
  await page.click(linkSelector);
  await settle(1500);
  return href;
}

function expectOutboundClick(page, href) {
  expect(page.sent.some(s => s.en === 'click' && s['ep.outbound'] === 'true' && s['ep.link_url'] === href),
    `離脱クリックの click(outbound=true、${href})が送られていない`);
}

const kScenarios = {
  // 歯車: UTM 付きの landing → 乗せて離す → 乗せて開く → 最後までスクロール → 戻る → 見出しから About us → 隠す
  async gear() {
    const page = await openPage();
    await page.goto(`${kOrigin}/?utm_source=analytics-prod&utm_medium=test`, { waitUntil: 'domcontentloaded' });
    await waitEvent(page, 'gear_ready');
    await settle(1500);
    const discs = await findDiscs(page, 2);
    await hoverAt(page, discs[0].x, discs[0].y);
    await settle(700);
    await page.mouse.move(820, 580);
    await settle(300);
    await hoverAt(page, discs[1].x, discs[1].y);
    await settle(700);
    await page.mouse.click(discs[1].x, discs[1].y);
    await waitEvent(page, 'view_item');
    await settle(1000);
    await scrollToBottom(page);
    await settle(500);
    await page.goBack();
    await settle(1500);
    await page.click('#about-us-link');
    await settle(2000);
    await finish(page, `歯車(${discs[1].title} を開く)`);
  },
  // えらんだ絵: 開いて 1.5 秒待ち、一つ目の moment を開く。
  async pickup() {
    const page = await openPage();
    await page.goto(`${kOrigin}/pickup/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-item-list-id] a[data-item-id]');
    await settle(1500);
    await page.click('[data-item-list-id] a[data-item-id]');
    await waitEvent(page, 'view_item');
    await settle(1000);
    await finish(page, 'えらんだ絵');
  },
  // お店・About us・moment の本文: 外のサイトへのリンクを押す(拡張計測の離脱クリックが click を送る)。
  async shop() {
    const page = await openPage();
    await page.goto(`${kOrigin}/shop/`, { waitUntil: 'domcontentloaded' });
    const href = await clickOutbound(page);
    await finish(page, `お店(${href} を押す)`);
    expectOutboundClick(page, href);
  },
  async aboutUs() {
    const page = await openPage();
    await page.goto(`${kOrigin}/about-us/`, { waitUntil: 'domcontentloaded' });
    const href = await clickOutbound(page);
    await finish(page, `About us(${href} を押す)`);
    expectOutboundClick(page, href);
  },
  async momentLink() {
    const page = await openPage();
    await page.goto(`${kOrigin}${kOutboundMoment}`, { waitUntil: 'domcontentloaded' });
    const href = await clickOutbound(page);
    await finish(page, `moment の本文 ${kOutboundMoment}(${href} を押す)`);
    expectOutboundClick(page, href);
  },
  // 外のサイトから開いた landing の page_view は、参照元をそのサイトにする。
  async referrer() {
    const page = await openPage();
    await page.goto(`${kOrigin}/about-us/`, { waitUntil: 'domcontentloaded', referer: kExternalReferrer });
    await waitEvent(page, 'page_view');
    await settle(1000);
    await finish(page, `外のサイト(${kExternalReferrer})から About us`);
    const [view] = sentNamed(page, 'page_view');
    expect(view?.dr === kExternalReferrer, `landing の page_view の dr が ${view?.dr}`);
  },
  // 歯車を開いたままタブを隠す: その engagement の view_item_list と gear_leave(hidden)。
  async gearHidden() {
    const page = await openPage();
    await page.goto(`${kOrigin}/`, { waitUntil: 'domcontentloaded' });
    await waitEvent(page, 'gear_ready');
    await settle(2500);
    await finish(page, '歯車を隠す');
    const [leave] = sentNamed(page, 'gear_leave').filter(s => s['ep.leave_method'] === 'hidden');
    expect(leave !== undefined, 'gear_leave(hidden)が送られていない');
    // 見せた moment が 0 件だと view_item_list は積まれないので、突き合わせだけでは数え方が壊れても通る。
    const items = sentNamed(page, 'view_item_list').reduce((n, s) => n + Object.keys(s).filter(k => /^pr\d+$/.test(k)).length, 0);
    expect(items > 0 && String(items) === leave?.['epn.impression_count'],
      `view_item_list の items が ${items} 件(gear_leave の impression_count は ${leave?.['epn.impression_count']})`);
  },
  // サイトの中のリンク: 歯車 → 見出しのお店 → 本文のえらんだ絵 → 本文の歯車にもどる。歯車は作り直さない。
  async links() {
    const page = await openPage();
    await page.goto(`${kOrigin}/`, { waitUntil: 'domcontentloaded' });
    await waitEvent(page, 'gear_ready');
    await settle(1500);
    await page.click('#shop-link');
    await page.waitForSelector('.content a[href="/pickup/"]');
    await settle(1500);
    await page.click('.content a[href="/pickup/"]');
    // お店の本文にも「歯車にもどる」があるので、えらんだ絵の本文が来てから押す。
    await page.waitForSelector('.content [data-item-list-id="pickup"]');
    await settle(1500);
    await page.click('.content a[href="/"]');
    await settle(2000);
    await finish(page, 'リンクでたどる(歯車 → お店 → えらんだ絵 → 歯車)');
    const vias = sentNamed(page, 'page_view').map(s => s['ep.nav_via']);
    expect(JSON.stringify(vias) === JSON.stringify(['landing', 'header', 'link', 'link']), `page_view の nav_via が ${vias.join(' → ')}`);
    expect(sentNamed(page, 'gear_ready').length === 1, `gear_ready が ${sentNamed(page, 'gear_ready').length} 回`);
  },
  async video() {
    const page = await openPage();
    await page.goto(`${kOrigin}${kVideoMoment}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.content video');
    await settle(1000);
    await page.$eval('.content video', v => {
      v.muted = true;
      return v.play();
    });
    await waitEvent(page, 'media_complete');
    await page.$eval('.content video', v => v.pause());
    await finish(page, `動画 ${kVideoMoment}`);
  },
  async audio() {
    const page = await openPage();
    await page.goto(`${kOrigin}${kAudioMoment}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.content audio');
    await settle(1000);
    await page.$eval('.content audio', a => {
      a.muted = true;
      a.playbackRate = 8;
      return a.play();
    });
    await waitEvent(page, 'media_complete');
    await finish(page, `音声 ${kAudioMoment}`);
  },
  // YouTube: プレーヤーの真ん中を押して再生し、最後まで見る。
  async youtube() {
    const page = await openPage();
    await page.goto(`${kOrigin}${kYouTubeMoment}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.content iframe.youtube');
    await settle(4000);
    const box = await (await page.$('.content iframe.youtube')).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await waitEvent(page, 'media_complete', 90000);
    await finish(page, `YouTube ${kYouTubeMoment}`);
  },
  // YouTube: 再生 → 止める → 続きから最後まで → 閉じて歯車へ → 戻るで戻ってもう一度再生する。
  // media_* は見せるたびに 1 回ずつ(止めて続けても送り直さない)。
  async youtubeReplay() {
    const page = await openPage();
    await page.goto(`${kOrigin}${kYouTubeMoment}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.content iframe.youtube');
    await settle(4000);
    const clickPlayer = async () => {
      const box = await (await page.$('.content iframe.youtube')).boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    await clickPlayer();
    await waitEvent(page, 'media_start');
    await settle(5000);
    await clickPlayer(); // 止める
    await settle(3000);
    await clickPlayer(); // 続きから
    await waitEvent(page, 'media_complete', 90000);
    await page.click('.close-button');
    await waitEvent(page, 'gear_ready');
    // 歯車の絵を読み終える前に離れると、Texture.ts の onLoad_ が例外を投げる(#141)ので、読み終えるまで待つ。
    await page.waitForNetworkIdle({ idleTime: 1000, timeout: 60000 });
    await page.goBack();
    await page.waitForSelector('.content iframe.youtube');
    await settle(4000);
    await clickPlayer();
    await page.waitForFunction(() => dataLayer.filter(a => a[0] === 'event' && a[1] === 'media_start').length >= 2, { timeout: 30000 });
    await settle(1000);
    // 隠した後に media_progress が積まれないよう、止めてから隠す。
    await clickPlayer();
    await settle(1000);
    await finish(page, `YouTube を止めて続け、戻ってもう一度 ${kYouTubeMoment}`);
    expect(sentNamed(page, 'media_start').length === 2, `media_start が ${sentNamed(page, 'media_start').length} 回`);
    expect(sentNamed(page, 'media_complete').length === 1, `media_complete が ${sentNamed(page, 'media_complete').length} 回`);
    // 止めて続けても送り直さない(2 回目の表示は、25% に届く前に止める)。
    const percents = sentNamed(page, 'media_progress').map(s => s['epn.media_percent']);
    expect(JSON.stringify(percents) === JSON.stringify(['25', '50', '75']), `media_progress が ${percents.join(' / ')}`);
    const media = page.sent.filter(s => s.en.startsWith('media_'));
    expect(media.every(s => s['ep.platform'] === 'youtube'), 'media_* の platform が youtube でない');
  },
};

const names = process.argv.slice(2).length > 0 ? process.argv.slice(2) : Object.keys(kScenarios);
// 本物の GA に送り始める前に、シナリオ名を確かめる。
const unknown = names.filter(name => !(name in kScenarios));
if (unknown.length > 0) {
  await browser.close();
  throw new Error(`シナリオ ${unknown.join(' / ')} は無い(${Object.keys(kScenarios).join(' / ')})`);
}
for (const name of names) {
  try {
    await kScenarios[name]();
  } catch (e) {
    failures++;
    console.log(`\n=== ${name}: 失敗\n${e.stack}`);
  }
}
await browser.close();
console.log(failures === 0 ? '\nok' : `\n${failures} 件の食い違い`);
process.exitCode = failures === 0 ? 0 : 1;
