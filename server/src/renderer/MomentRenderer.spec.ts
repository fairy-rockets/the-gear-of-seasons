import { describe, it } from 'mocha';
import assert from 'assert';
import dayjs from 'dayjs';

import MomentRenderer from './MomentRenderer.js';
import { Moment, MomentSummary } from '../shelf/Moment.js';
import { Entity } from '../shelf/Entity.js';
import Shelf from '../shelf/Shelf.js';
import { EntityAnnotation } from '../shelf/EntityAnnotation.js';

describe("MomentRenderer.renderNavigationFooter", () => {
  it("prev/next 両方ある場合はリンクになる", () => {
    const prev: MomentSummary = {
      timestamp: dayjs('2020-01-01 00:00:00'),
      title: 'まえの絵',
      iconID: 'aaa',
      status: 'published',
    };
    const next: MomentSummary = {
      timestamp: dayjs('2020-01-03 00:00:00'),
      title: 'つぎの絵',
      iconID: 'bbb',
      status: 'published',
    };
    const html = MomentRenderer.renderNavigationFooter(prev, next);
    assert.ok(html.includes('<a class="moment-footer-prev" data-nav-via="footer_prev" href="/2020/01/01/00:00:00/" title="まえの絵">← まえの絵</a>'));
    assert.ok(html.includes('<a class="moment-footer-next" data-nav-via="footer_next" href="/2020/01/03/00:00:00/" title="つぎの絵">つぎの絵 →</a>'));
    assert.ok(html.includes('<a class="moment-footer-gear" data-nav-via="footer_gear" href="/">歯車にもどる</a>'));
    // omote の World は、リンクを横取りするときに data-nav-via を nav_via にする(client/src/omote/Analytics.ts の NavVia)。
    assert.ok(html.includes('<nav class="moment-footer-links" data-nav-via="footer_link">'));
    assert.ok(html.includes('<a href="/pickup/">🏮 えらんだ絵をみる</a>'));
    assert.ok(html.includes('<a href="/shop/">お店</a>'));
  });

  it("prev/next が無い場合は disabled な span になる", () => {
    const html = MomentRenderer.renderNavigationFooter(null, null);
    assert.ok(html.includes('<span class="moment-footer-prev disabled">← まえの絵</span>'));
    assert.ok(html.includes('<span class="moment-footer-next disabled">つぎの絵 →</span>'));
    assert.ok(!html.includes('moment-footer-prev"'));
    assert.ok(!html.includes('moment-footer-next"'));
  });

  it("title に含まれる HTML はエスケープされる", () => {
    const prev: MomentSummary = {
      timestamp: dayjs('2020-01-01 00:00:00'),
      title: '<script>alert(1)</script>',
      iconID: 'aaa',
      status: 'published',
    };
    const html = MomentRenderer.renderNavigationFooter(prev, null);
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;'));
  });
});

describe("MomentRenderer.render", () => {
  const entities: Entity[] = [
    {
      type: 'image', location: 'internal',
      id: 'img',
      mediumID: 'img-medium',
      iconID: 'img-icon',
      mimeType: 'image/jpeg',
      timestamp: undefined,
      width: 4000,
      height: 3000,
    },
    {
      type: 'video', location: 'internal',
      id: 'vid',
      iconID: 'vid-icon',
      mimeType: 'video/mp4',
      timestamp: undefined,
      width: 640,
      height: 480,
      duration: 10,
    },
    {
      type: 'audio', location: 'internal',
      id: 'aud',
      iconID: 'aud-icon',
      mimeType: 'audio/mpeg',
      timestamp: undefined,
      duration: 10,
    },
    {
      type: 'video', location: 'external',
      id: 'yt',
      iconID: 'yt-icon',
     
      timestamp: undefined,
      width: 1280,
      height: 720,
      duration: 8315,
      externalRef: { platform: 'youtube', id: '5WDuZByHZQA' },
    },
    {
      type: 'video', location: 'external',
      id: 'shorts',
      iconID: 'shorts-icon',
     
      timestamp: undefined,
      width: 508,
      height: 720,
      duration: 60,
      externalRef: { platform: 'youtube', id: 'jLfOrvniehM' },
    },
  ];
  // render が使う Shelf の読み取りだけを用意し、DB を立てずに済ませる。
  const shelf = {
    findEntity: async (id: string) => {
      if (id === 'img2') return { ...entities[0], id };
      return entities.find((e) => e.id === id) ?? null;
    },
    findEntityAnnotations: async () => new Map<string, EntityAnnotation>(),
  } as unknown as Shelf;
  const render = (text: string, renderer = new MomentRenderer(shelf), intent: string | null = null) => {
    const moment: Moment = {
      timestamp: dayjs('2020-01-01 00:00:00'),
      subjectMonthDay: null,
      title: 'title',
      author: 'author',
      text: text,
      iconID: undefined,
      status: 'published',
      tier: 'normal',
      series: [],
      intent,
    };
    return renderer.render(dayjs('2020-01-02 00:00:00'), moment);
  };

  const annotation = (alt: string | null, humanVerified = true): EntityAnnotation => ({
    entityID: 'img', methods: null, materials: null, subject: null, alt, description: null, tags: null, palette: null,
    characters: null, note: null, humanVerified,
  });
  const annotatedRenderer = (values: EntityAnnotation[], calls: string[][] = []) => new MomentRenderer({
    ...shelf,
    findEntityAnnotations: async (ids: string[]) => {
      calls.push(ids);
      return new Map(values.map((value) => [value.entityID, value]));
    },
  } as unknown as Shelf);

  it("画像注釈の alt を元の空白を保って表示する", async () => {
    const html = await render('[image entity="img"]', annotatedRenderer([annotation('  季節の絵  ')]));
    assert.ok(html.includes('alt="  季節の絵  "'), html);
  });

  it("未確認の画像注釈の alt も表示する", async () => {
    const html = await render('[image entity="img"]', annotatedRenderer([annotation('未確認の説明', false)]));
    assert.ok(html.includes('alt="未確認の説明"'), html);
  });

  for (const [name, values] of [
    ['null', [annotation(null)]],
    ['空文字', [annotation('')]],
    ['空白のみ', [annotation(' \t\n　')]],
    ['注釈なし', []],
  ] as [string, EntityAnnotation[]][]) {
    it(`${name}の場合は従来の alt を使う`, async () => {
      const html = await render('[image entity="img"]', annotatedRenderer(values));
      assert.ok(html.includes('alt="an image."'), html);
    });
  }

  it("alt を属性としてエスケープする", async () => {
    const html = await render('[image entity="img"]', annotatedRenderer([annotation('"<絵>&')]));
    assert.ok(html.includes('alt="&quot;&lt;絵&gt;&amp;"'), html);
  });

  it("画像 ID のみ重複を除いて一度に注釈を取得する", async () => {
    const calls: string[][] = [];
    const html = await render('[image entity="img"][video entity="vid"][image entity="img2"][image entity="img"][audio entity="aud"][image]',
      annotatedRenderer([annotation('画像の説明')], calls));
    assert.deepStrictEqual(calls, [['img', 'img2']]);
    assert.strictEqual(html.split('alt="画像の説明"').length - 1, 2);
    assert.ok(html.includes('alt="an image."'), html);
  });

  it("画像 ID がなければ注釈を取得せず、他のメディアの出力も変えない", async () => {
    const calls: string[][] = [];
    const text = '[video entity="vid"][audio entity="aud"][link entity="img"][image]';
    const html = await render(text, annotatedRenderer([annotation('画像の説明')], calls));
    assert.deepStrictEqual(calls, []);
    assert.strictEqual(html, await render(text));
    assert.ok(!html.includes('aria-label'), html);
  });

  it("同じ renderer の並行描画で注釈が混ざらない", async () => {
    let call = 0;
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const renderer = new MomentRenderer({
      ...shelf,
      findEntityAnnotations: async () => {
        call++;
        return new Map([['img', annotation(call === 1 ? '最初の説明' : '次の説明')]]);
      },
      findEntity: async (id: string) => {
        await firstBlocked;
        return shelf.findEntity(id);
      },
    } as unknown as Shelf);
    const first = render('[image entity="img"]', renderer);
    const second = render('[image entity="img"]', renderer);
    releaseFirst();
    const [firstHTML, secondHTML] = await Promise.all([first, second]);
    assert.ok(firstHTML.includes('alt="最初の説明"'), firstHTML);
    assert.ok(secondHTML.includes('alt="次の説明"'), secondHTML);
  });

  it("intent（ねらい）は omote に出さない", async () => {
    const html = await render('ほんぶん', undefined, 'ないしょのねらい');
    assert.ok(html.includes('ほんぶん'), html);
    assert.ok(!html.includes('ないしょのねらい'), html);
  });

  it("画像は medium を表示し、元画像へはリンクしない", async () => {
    const html = await render('[image entity="img"]');
    assert.ok(html.includes('src="/entity/img/medium"'));
    assert.ok(!html.includes('href="/entity/img"'));
    assert.ok(!html.includes('<a '));
  });

  it("画像に link= があればそこへリンクする", async () => {
    const html = await render('[image entity="img" link="https://example.com/"]');
    assert.ok(html.includes('<a href="https://example.com/"'));
    assert.ok(html.includes('src="/entity/img/medium"'));
  });

  it("画像のキャプションはリンクの外にプレーンテキストとして表示する", async () => {
    const block = 'image entity="img" link="https://example.com/"';
    const original = await render(`[${block}]`);
    const html = await render(`[${block} caption="<b>雪</b> & 氷 &lt;"]`);
    const linkedImage = original.slice(original.indexOf('<a href='));
    assert.ok(linkedImage.startsWith('<a href='));
    assert.ok(html.endsWith(`<figure class="media-figure">${linkedImage}<figcaption>&lt;b>雪&lt;/b> &amp; 氷 &amp;lt;</figcaption></figure>`));
  });

  it("保存した動画と外部動画の両方にキャプションを表示する", async () => {
    for (const [id, tag] of [['vid', 'video'], ['yt', 'iframe']]) {
      const original = await render(`[video entity="${id}"]`);
      const captioned = await render(`[video entity="${id}" caption="雪の動画"]`);
      const media = original.slice(original.indexOf(`<${tag} `));
      assert.ok(media.startsWith(`<${tag} `));
      assert.ok(captioned.endsWith(`<figure class="media-figure">${media}<figcaption>雪の動画</figcaption></figure>`));
    }
  });

  it("空文字と空白のみのキャプションは省略する", async () => {
    const blocks = ['image entity="img"', 'video entity="vid"', 'video entity="yt"'];
    for (const block of blocks) {
      const original = await render(`[${block}]`);
      assert.ok(!original.includes('<figure'));
      for (const caption of ['', ' \t\n　']) {
        assert.strictEqual(await render(`[${block} caption="${caption}"]`), original);
      }
    }
  });

  it("ギャラリーでも画像の alt を一度だけ取得し、本文順に画像と動画を表示する", async () => {
    const calls: string[][] = [];
    const html = await render(
      '[gallery columns="3" caption="<雪>"][image entity="img" caption="絵"][video entity="yt"][video entity="vid"][/gallery][image entity="img"]',
      annotatedRenderer([annotation('白い町')], calls));
    assert.deepStrictEqual(calls, [['img']]);
    assert.match(html, /<figure class="media-figure"><div class="media-gallery" style="--gallery-columns: 3;"><div><figure class="media-figure"><img [^>]*alt="白い町"[^>]*><figcaption>絵<\/figcaption><\/figure><\/div><div><iframe [^>]*data-entity="yt"[^>]*><\/iframe><\/div><div><video [^>]*data-entity="vid"[^>]*>/);
    assert.match(html, /<\/video><\/div><\/div><figcaption>&lt;雪><\/figcaption><\/figure><img /);
  });

  it("画像の link= はエスケープされる", async () => {
    const html = await render('[image entity="img" link="https://example.com/?a=1&b=2"]');
    assert.ok(html.includes('<a href="https://example.com/?a=1&amp;b=2"'));
  });

  it("動画は元ファイルを再生元にし、再生できないブラウザ向けに元ファイルへのリンクを残す", async () => {
    const html = await render('[video entity="vid"]');
    assert.ok(html.includes('src="/entity/vid"'));
    assert.ok(html.includes('<a href="/entity/vid">Click to play.</a>'));
  });

  it("外部（YouTube）の動画は youtube-nocookie の iframe にし、<video> や元ファイルへのリンクを出さない", async () => {
    const html = await render('[video entity="yt"]');
    assert.ok(html.startsWith('<div class="moment-info">'));
    const iframe = /<iframe [^>]*><\/iframe>/.exec(html)?.[0] ?? '';
    assert.ok(iframe.startsWith('<iframe class="embed external youtube" src="https://www.youtube-nocookie.com/embed/5WDuZByHZQA?enablejsapi=1"'), html);
    assert.ok(iframe.includes('title="YouTube video player"'), iframe);
    assert.ok(iframe.includes('loading="lazy"'), iframe);
    assert.ok(iframe.includes('allowfullscreen'), iframe);
    assert.ok(iframe.includes('referrerpolicy="strict-origin-when-cross-origin"'), iframe);
    assert.ok(iframe.includes('data-entity="yt" data-type="video"'), iframe);
    assert.ok(!html.includes('<video'), html);
    assert.ok(!html.includes('/entity/yt'), html);
  });

  it("外部の動画の縦横比と幅の上限は、埋め込みの大きさから付ける（Shorts は縦長）", async () => {
    assert.ok((await render('[video entity="yt"]')).includes('style="aspect-ratio: 1280 / 720; max-width: 1280px; --embed-aspect-ratio: (1280 / 720);"'));
    assert.ok((await render('[video entity="shorts"]')).includes('style="aspect-ratio: 508 / 720; max-width: 508px; --embed-aspect-ratio: (508 / 720);"'));
  });

  it("音声は元ファイルを再生元にする", async () => {
    const html = await render('[audio entity="aud"]');
    assert.ok(html.includes('src="/entity/aud"'));
  });

  it("画像・動画・音声の要素に、entity の id と種類を data 属性で付ける", async () => {
    const html = await render('[image entity="img" link="https://example.com/"][video entity="vid"][audio entity="aud"]');
    assert.ok(/<img [^>]*data-entity="img" data-type="image"/.test(html), html);
    assert.ok(/<video [^>]*data-entity="vid" data-type="video"/.test(html), html);
    assert.ok(/<audio [^>]*data-entity="aud" data-type="audio"/.test(html), html);
    // 画像を包むリンクやほかの要素には付けない。
    assert.strictEqual(html.split('data-entity=').length - 1, 3, html);
  });

  it("[link] ブロックは元ファイルへリンクする", async () => {
    const html = await render('[link entity="img" text="[フルサイズ]"]');
    assert.ok(html.includes('<a href="/entity/img"'));
    assert.ok(html.includes('>[フルサイズ]</a>'));
  });
});
