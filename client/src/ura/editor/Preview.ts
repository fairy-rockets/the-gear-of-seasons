import { Idiomorph } from 'idiomorph';
import twemoji from 'twemoji';
import AnnotationDrawer, { kEntityID } from './AnnotationDrawer';
import Editor from './Editor';
import { kEmojiURLBase } from '../../constant';

let nextPreviewID = 0;

export default class Preview {
  private readonly id_ = ++nextPreviewID;
  private readonly container_: HTMLDivElement;
  private editor_: Editor | null;
  private drawer_: AnnotationDrawer | null;
  constructor(container: HTMLDivElement) {
    this.container_ = container;
    // 複製した img に Twemoji の onerror は引き継がれないため、読み込み失敗時は元の絵文字を表示する。
    // FIXME: Twemoji の onerror が差分更新後も動くようになったら、この処理を外す。
    // https://github.com/bigskysoftware/idiomorph/issues/171
    container.addEventListener('error', (event) => {
      const image = event.target;
      if (image instanceof HTMLImageElement && image.matches('img.emoji')) {
        image.replaceWith(image.alt);
      }
    }, true);
    this.editor_ = null;
    this.drawer_ = null;
  }
  init(editor: Editor, drawer: AnnotationDrawer) {
    this.editor_ = editor;
    this.drawer_ = drawer;
  }
  onChange(body: string) {
    // 文字列に対して parse すると属性値の絵文字まで <img> に置換されて壊れるので、DOM に対して parse する。
    // template 内で次の DOM を組み立てると、画面に入るまでメディアの読み込みが始まらない。
    const template = document.createElement('template');
    const next = template.content.ownerDocument.importNode(this.container_, false);
    template.content.append(next);
    next.innerHTML = body;
    twemoji.parse(next, {
      base: kEmojiURLBase,
    });
    const occurrences = new Map<string, HTMLElement[]>();
    for (const media of next.querySelectorAll<HTMLElement>(':is(img, video, audio, iframe)[data-entity]:not([id])')) {
      const entity = media.dataset.entity!;
      if (!kEntityID.test(entity)) {
        continue;
      }
      const group = occurrences.get(entity) ?? [];
      group.push(media);
      occurrences.set(entity, group);
    }
    for (const [entity, group] of occurrences) {
      // 重複数が変わるとどの枠が残ったか分からないので、その entity だけ全枠を作り直す。
      group.forEach((media, index) => {
        media.id = `preview-${this.id_}-${entity}-${group.length}-${index}`;
      });
    }
    this.drawer_!.decorate(next);
    // 単一のルートを渡すと、Idiomorph が比較前に子ノードを通常の文書へ移さずに済む。
    Idiomorph.morph(this.container_, next, { morphStyle: 'outerHTML' });
  }
}
