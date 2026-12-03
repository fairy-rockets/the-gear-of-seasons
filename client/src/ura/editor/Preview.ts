import Idiomorph from 'idiomorph';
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
    // Idiomorph が複製する img には Twemoji の onerror が移らない。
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
    const next = document.createElement('div');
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
    Idiomorph.morph(this.container_, Array.from(next.childNodes), { morphStyle: 'innerHTML' });
  }
}
