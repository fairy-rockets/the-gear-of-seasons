import * as protocol from '../../protocol';
import { DraftControls, generateAnnotationDraft, makeDraftControls } from './AnnotationDraft';
import Editor from './Editor';
import { describeError, describeResponseError, showToast } from './Toast';

type AnnotationField = protocol.AnnotationField;
type AnnotationValues = protocol.AnnotationValues;

// 読んだ注釈。entity ごとに1つで、プレビューを描き直しても残す。
type Entry = {
  type: protocol.EntityType;
  annotation: AnnotationValues;
};

// 入力欄の種類。項目と種類の対応は kKinds。
type Kind =
  { kind: 'enum', values: readonly string[] } |
  // rows があれば、その行数の textarea。無ければ 1 行の input。
  { kind: 'string', rows?: number } |
  // suggestions は、押すと欄にその値を足したり外したりするボタン。候補に無い値も欄に書ける。
  { kind: 'list', suggestions?: readonly string[] } |
  // 順序のない集合。値ごとのチェックで、どれも付いていなければ null（未入力）。読む値は values の順に並べる。
  { kind: 'set', values: readonly string[] } |
  { kind: 'checkbox' };

// Record にしてあるので、protocol.ts に項目を足すと、ここに足すまでコンパイルが通らない。
const kKinds: Record<AnnotationField, Kind> = {
  methods: { kind: 'set', values: protocol.kAnnotationMethods },
  materials: { kind: 'list', suggestions: protocol.kMaterialSuggestions },
  subject: { kind: 'string' },
  alt: { kind: 'string', rows: 5 },
  description: { kind: 'string', rows: 6 },
  tags: { kind: 'list' },
  palette: { kind: 'enum', values: protocol.kAnnotationPalettes },
  characters: { kind: 'list' },
  note: { kind: 'string', rows: 3 },
  humanVerified: { kind: 'checkbox' },
};

// 欄の見出し。DB とキュレーションのファイルと同じ名前にする。
const kLabels: Record<AnnotationField, string> = {
  methods: 'methods',
  materials: 'materials',
  subject: 'subject',
  alt: 'alt',
  description: 'description',
  tags: 'tags',
  palette: 'palette',
  characters: 'characters',
  note: 'note',
  humanVerified: 'human_verified',
};

const kTypeLabels: Record<protocol.EntityType, string> = {
  image: '画像',
  video: '動画',
  audio: '音声',
};

// GET /annotations の1度に読む数の上限（サーバーと同じ）。
const kMaxFindIDs = 256;

// entity の id の形（サーバーと同じ、md5）。合わない id には印を付けず、読みにも行かない。
export const kEntityID = /^[0-9a-f]{32}$/;

const kLoadToastKey = 'annotation-load';
const kGeneratedFields: readonly (keyof protocol.Annotation.Draft.Values)[] = [
  'methods', 'materials', 'subject', 'alt', 'description', 'tags', 'palette', 'note',
];

// 1つの項目の入力欄。触っていない項目は、読んだ値のまま送る（import で入った '' などを黙って null にしない）。
type Input = {
  elem: HTMLElement;
  touched: boolean;
  read: () => AnnotationValues[AnnotationField];
  writeDraft?: (value: NonNullable<AnnotationValues[AnnotationField]>) => void;
};

type Opened = {
  id: string;
  entry: Entry;
  // 読んだ値（保存したあとは保存した値）。触っていない項目はこの値を送る。
  original: AnnotationValues;
  inputs: Map<AnnotationField, Input>;
  draftControls: DraftControls | null;
};

type Mark = { state: 'loading' | protocol.AnnotationState, label: string };

const kMarkLabels: Record<protocol.AnnotationState, string> = {
  unentered: '注釈：未入力',
  unverified: '注釈：未確認',
  verified: '注釈：確認済み',
};

function markOf(entry: Entry | undefined): Mark {
  if (entry === undefined) {
    return { state: 'loading', label: '注釈：…' };
  }
  const state = protocol.annotationState(entry.type, entry.annotation);
  return { state, label: kMarkLabels[state] };
}

async function fetchAnnotations(ids: string[]): Promise<protocol.Annotation.Find.Response['entities']> {
  const entities: protocol.Annotation.Find.Response['entities'] = [];
  for (let i = 0; i < ids.length; i += kMaxFindIDs) {
    const chunk = ids.slice(i, i + kMaxFindIDs);
    const r = await fetch(`/annotations?ids=${chunk.map(encodeURIComponent).join(',')}`, {
      headers: { 'Accept': 'application/json' },
    });
    if (!r.ok) {
      throw new Error(await describeResponseError(r));
    }
    const result = await r.json() as protocol.Annotation.Find.Response;
    entities.push(...result.entities);
  }
  return entities;
}

function splitList(text: string): string[] {
  return text.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
}

// プレビューのメディアから開く、注釈の引き出し。本文の入力欄（左の列）の上にかぶせて出す。
export default class AnnotationDrawer {
  private readonly column_: HTMLElement;
  private readonly preview_: HTMLElement;
  private readonly drawer_: HTMLDivElement;
  private readonly icon_: HTMLImageElement;
  private readonly title_: HTMLDivElement;
  private readonly form_: HTMLDivElement;
  private readonly status_: HTMLDivElement;
  private readonly save_: HTMLButtonElement;
  private readonly close_: HTMLButtonElement;
  private editor_: Editor | null;
  private readonly annotations_: Map<string, Entry>;
  private readonly loading_: Set<string>;
  private opened_: Opened | null;
  // 開こうとして、注釈を読み直している entity。読み直しの間に別のメディアを選んだら、後の方だけを開く。
  private opening_: string | null;
  // 開くたびに1つ増やす番号。読み直しの応答は、最新の番号のものだけを扱う。
  // 同じ entity を開き直したとき、前の読み直しの古い応答で欄を組まないため（opening_ の id では見分けられない）。
  private openSeq_: number;
  private operation_: 'save' | 'generate' | null;

  constructor(column: HTMLElement, preview: HTMLElement) {
    this.column_ = column;
    this.preview_ = preview;
    this.editor_ = null;
    this.annotations_ = new Map();
    this.loading_ = new Set();
    this.opened_ = null;
    this.opening_ = null;
    this.openSeq_ = 0;
    this.operation_ = null;

    this.drawer_ = document.createElement('div');
    this.drawer_.classList.add('annotation-drawer');
    this.drawer_.hidden = true;

    const header = document.createElement('div');
    header.classList.add('annotation-header');
    this.icon_ = document.createElement('img');
    this.icon_.classList.add('annotation-icon');
    this.icon_.alt = '';
    header.appendChild(this.icon_);
    this.title_ = document.createElement('div');
    this.title_.classList.add('annotation-title');
    header.appendChild(this.title_);
    this.close_ = document.createElement('button');
    this.close_.type = 'button';
    this.close_.classList.add('annotation-close');
    this.close_.title = '閉じる';
    this.close_.textContent = '×';
    this.close_.addEventListener('click', () => this.close());
    // 保存ボタンは、moment の SAVE と同じく上の帯に置き、閉じるボタンの左に並べる。
    this.save_ = document.createElement('button');
    this.save_.type = 'button';
    this.save_.classList.add('annotation-save');
    this.save_.textContent = '注釈を保存';
    this.save_.addEventListener('click', () => this.save());
    header.appendChild(this.save_);
    header.appendChild(this.close_);
    this.drawer_.appendChild(header);

    this.status_ = document.createElement('div');
    this.status_.classList.add('annotation-status');
    this.status_.setAttribute('role', 'status');
    this.drawer_.appendChild(this.status_);

    this.form_ = document.createElement('div');
    this.form_.classList.add('annotation-form');
    this.form_.addEventListener('input', () => this.updateStatus_());
    this.form_.addEventListener('change', () => this.updateStatus_());
    this.drawer_.appendChild(this.form_);

    column.appendChild(this.drawer_);

    this.preview_.addEventListener('click', this.onPreviewClick_.bind(this));
  }

  init(editor: Editor) {
    this.editor_ = editor;
  }

  isOpen(): boolean {
    return this.opened_ !== null;
  }

  // プレビューを描き直すたびに呼ぶ。各メディアの直前に印を差し込み、まだ読んでいない注釈を読む。
  decorate(preview: HTMLElement) {
    const unread = new Set<string>();
    for (const media of Array.from(preview.querySelectorAll<HTMLElement>('[data-entity]'))) {
      const id = media.dataset.entity!;
      if (!kEntityID.test(id)) {
        continue;
      }
      const mark = document.createElement('button');
      mark.type = 'button';
      mark.classList.add('annotation-mark');
      // 印には data-entity を付けない（[data-entity] はメディアだけを指すようにする）。
      mark.dataset.annotation = id;
      // 画像を包むリンクの中には入れない。
      const anchor = media.parentElement !== null && media.parentElement.tagName === 'A' ? media.parentElement : media;
      anchor.parentNode!.insertBefore(mark, anchor);
      if (this.opened_ !== null && this.opened_.id === id) {
        media.classList.add('annotation-selected');
      }
      if (!this.annotations_.has(id) && !this.loading_.has(id)) {
        unread.add(id);
      }
    }
    this.refreshMarks_(preview);
    if (unread.size > 0) {
      this.load_([...unread]);
    }
  }

  // 保存していない入力があれば、確かめてから閉じる。閉じたら true。
  // 保存と下書き生成の通信中は閉じない。
  close(): boolean {
    if (this.opened_ === null) {
      return true;
    }
    if (this.isBusy() || !this.confirmDiscard_()) {
      return false;
    }
    this.opened_ = null;
    this.show_(false);
    this.form_.replaceChildren();
    this.select_(null);
    this.editor_!.updateUnsavedChanges();
    return true;
  }

  // 引き出しは本文の入力欄の列を覆うので、開いている間は覆った要素に inert を付け、Tab でフォーカスが移らないようにする。
  private show_(visible: boolean) {
    this.drawer_.hidden = !visible;
    for (const child of Array.from(this.column_.children)) {
      if (child !== this.drawer_) {
        child.toggleAttribute('inert', visible);
      }
    }
  }

  private setOperation_(operation: 'save' | 'generate' | null, draftResult?: string) {
    this.operation_ = operation;
    this.form_.inert = operation === 'generate';
    this.updateStatus_({ draftResult });
  }

  isBusy(): boolean {
    return this.operation_ !== null;
  }

  // moment の SAVE・削除の通信中は、注釈を保存しない（Editor が通信の始めと終わりに呼ぶ）。
  onEditorBusyChanged() {
    this.updateButtons_();
  }

  private updateButtons_() {
    const busy = this.isBusy();
    this.save_.disabled = busy || this.editor_!.isBusy();
    this.close_.disabled = busy;
    const opened = this.opened_;
    const controls = opened?.draftControls;
    if (opened != null && controls != null) {
      controls.elem.hidden = opened.original.humanVerified;
      controls.start.textContent = this.operation_ === 'generate' ? '生成中…' : '下書きを生成';
      controls.start.disabled = this.save_.disabled || controls.elem.hidden ||
        opened.inputs.get('humanVerified')!.read() === true || controls.options() === null;
    }
  }

  async save() {
    const opened = this.opened_;
    if (opened === null || this.save_.disabled) {
      return;
    }
    const values = this.values_(opened);
    const req: protocol.Annotation.Save.Request = {
      entityID: opened.id,
      annotation: values,
    };
    this.setOperation_('save');
    try {
      const r = await fetch('/annotation', {
        method: 'POST',
        body: JSON.stringify(req),
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        }});
      if (!r.ok) {
        throw new Error(await describeResponseError(r));
      }
    } catch (e) {
      // 失敗したときは入力を残す
      console.error(e);
      showToast(`注釈を保存できませんでした: ${describeError(e)}`);
      return;
    } finally {
      this.setOperation_(null);
    }
    opened.entry.annotation = values;
    opened.original = values;
    for (const [field, input] of opened.inputs) {
      // string[] は === だと参照比較になるため、JSON.stringify で要素の順番を含めて比較する。
      if (JSON.stringify(input.read()) === JSON.stringify(values[field])) {
        input.touched = false;
      }
    }
    this.refreshMarks_();
    this.updateStatus_({ saved: true });
  }

  private async generateDraft_() {
    const opened = this.opened_;
    const controls = opened?.draftControls;
    if (opened == null || controls == null || controls.start.disabled) {
      return;
    }
    const options = controls.options();
    if (options === null) {
      return;
    }
    const req: protocol.Annotation.Draft.Request = {
      entityID: opened.id,
      ...this.editor_!.annotationDraftContext(),
      ...options,
    };
    this.setOperation_('generate');
    let message: string | undefined;
    try {
      const draft = await generateAnnotationDraft(req);
      const changed = this.applyDraft_(opened, draft);
      message = changed ? '下書きを入力しました。内容を確認して保存してください' : '下書きで補える未入力項目はありませんでした';
    } catch (e) {
      console.error(e);
      showToast(`下書きを生成できませんでした: ${describeError(e)}`);
    } finally {
      this.setOperation_(null, message);
    }
  }

  private applyDraft_(opened: Opened, draft: protocol.Annotation.Draft.Values): boolean {
    let changed = false;
    for (const field of kGeneratedFields) {
      const input = opened.inputs.get(field);
      const value = draft[field];
      // null は未入力。触った欄と、明示的な空文字・空リストはそのままにする。
      if (input?.writeDraft === undefined || input.touched || opened.original[field] !== null || value === null) {
        continue;
      }
      // methods を先に反映し、残した手入力も含めて材料を書けるか判断する。
      if (field === 'materials' && !protocol.canHaveMaterials(this.values_(opened).methods)) {
        continue;
      }
      input.writeDraft(value);
      changed = input.read() !== null || changed;
    }
    return changed;
  }

  private onPreviewClick_(event: MouseEvent) {
    const target = event.target as Element;
    const mark = target.closest<HTMLElement>('.annotation-mark');
    if (mark !== null) {
      event.preventDefault();
      this.open_(mark.dataset.annotation!);
      return;
    }
    // 動画と音声はクリックが再生の操作とぶつかるので、印からだけ開く。
    const image = target.closest<HTMLElement>('img[data-entity]');
    if (image !== null) {
      event.preventDefault();
      if (kEntityID.test(image.dataset.entity!)) {
        this.open_(image.dataset.entity!);
      }
      return;
    }
    // プレビューの中では、画像を包むリンクでページを移らない。
    const link = target.closest('a');
    if (link !== null && link.querySelector('[data-entity]') !== null) {
      event.preventDefault();
    }
  }

  // 開くたびに、その entity の注釈を読み直して欄を組む。ほかのタブや import で変わった値を、
  // 前に読んだ値のまま保存して黙って戻さないため。読み直せなければ開かない。
  private async open_(id: string) {
    // 注釈の保存・下書き生成、moment の SAVE・削除の通信中は、別のメディアを開かない。
    if (this.isBusy() || this.editor_!.isBusy()) {
      return;
    }
    // 開いているメディアをもう一度選んだら、閉じるボタンと同じく閉じる。
    if (this.opened_ !== null && this.opened_.id === id) {
      this.close();
      return;
    }
    if (!this.close()) {
      return;
    }
    // 読み直している間は、その印を読み込み中の表示にする（refreshMarks_）。
    // 別のメディアに乗り換えたときは、乗り換えた先の refreshMarks_ で元の表示に戻る。
    const seq = ++this.openSeq_;
    this.opening_ = id;
    this.refreshMarks_();
    let found: protocol.Annotation.Find.Response['entities'];
    try {
      found = await fetchAnnotations([id]);
    } catch (e) {
      console.error(e);
      if (seq === this.openSeq_) {
        this.opening_ = null;
        this.refreshMarks_();
        showToast(`注釈を読めないので、引き出しを開けません: ${describeError(e)}`);
      }
      return;
    }
    // 読み直している間に、別のメディアを選んだ。
    if (seq !== this.openSeq_) {
      return;
    }
    this.opening_ = null;
    const e = found.find((it) => it.entityID === id);
    if (e === undefined) {
      this.refreshMarks_();
      showToast(`entity が見つからないので、引き出しを開けません: ${id}`);
      return;
    }
    const entry: Entry = { type: e.type, annotation: e.annotation };
    this.annotations_.set(id, entry);
    this.refreshMarks_();
    const fields = protocol.kAnnotationFieldsByType[entry.type];
    const inputs = new Map<AnnotationField, Input>();
    // human_verified が確かめる範囲（その種類が持つ項目すべて）。human_verified が false の間だけ枠で囲む。
    // 欄は protocol.ts の kAnnotationFields の順に並べ、human_verified は最後。
    const draft = document.createElement('div');
    draft.classList.add('annotation-draft');
    this.form_.appendChild(draft);
    for (const field of protocol.kAnnotationFields) {
      if (!fields.includes(field)) {
        continue;
      }
      const input = makeInput(field, entry.annotation[field]);
      inputs.set(field, input);
      draft.appendChild(input.elem);
    }
    const verified = inputs.get('humanVerified')!;
    // 付けた・外した時点で、保存の前でも枠を切り替える。
    const updateVerified = () => draft.classList.toggle('annotation-unverified', verified.read() === false);
    verified.elem.addEventListener('change', updateVerified);
    updateVerified();
    const methods = inputs.get('methods');
    const materials = inputs.get('materials');
    if (methods !== undefined && materials !== undefined) {
      linkMaterials(methods, materials);
    }
    const draftControls = e.draftAvailable ? makeDraftControls(() => this.generateDraft_()) : null;
    if (draftControls !== null) {
      this.form_.appendChild(draftControls.elem);
    }
    this.opened_ = { id, entry, original: entry.annotation, inputs, draftControls };
    this.icon_.src = `/entity/${encodeURIComponent(id)}/icon`;
    this.title_.textContent = `${kTypeLabels[entry.type]}  ${id}`;
    this.show_(true);
    this.drawer_.scrollTop = 0;
    this.updateStatus_();
    this.select_(id);
  }

  // プレビューの中で、選んだメディアを枠で目立たせ、見える位置までスクロールする。
  private select_(id: string | null) {
    for (const media of Array.from(this.preview_.querySelectorAll<HTMLElement>('.annotation-selected'))) {
      media.classList.remove('annotation-selected');
    }
    if (id === null) {
      return;
    }
    let first: HTMLElement | null = null;
    for (const media of Array.from(this.preview_.querySelectorAll<HTMLElement>('[data-entity]'))) {
      if (media.dataset.entity === id) {
        media.classList.add('annotation-selected');
        first = first ?? media;
      }
    }
    first?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  private values_(opened: Opened): AnnotationValues {
    const values = { ...opened.original } as Record<AnnotationField, AnnotationValues[AnnotationField]>;
    for (const [field, input] of opened.inputs) {
      if (input.touched) {
        values[field] = input.read();
      }
    }
    return values as AnnotationValues;
  }

  hasUnsavedChanges(): boolean {
    if (this.opened_ === null) {
      return false;
    }
    return JSON.stringify(this.values_(this.opened_)) !== JSON.stringify(this.opened_.original);
  }

  private confirmDiscard_(): boolean {
    if (!this.hasUnsavedChanges()) {
      return true;
    }
    return confirm('保存していない注釈の入力があります。捨てますか？');
  }

  private updateStatus_({ saved, draftResult }: { saved?: boolean; draftResult?: string } = {}) {
    this.updateButtons_();
    this.editor_!.updateUnsavedChanges();
    const dirty = this.hasUnsavedChanges();
    const text = this.operation_ === 'generate' ? '下書きを生成中…' :
      draftResult ?? (dirty ? '保存していない入力があります' : saved ? '保存しました' : '');
    if (this.status_.textContent !== text) {
      this.status_.textContent = text;
    }
    this.status_.classList.toggle('annotation-status-dirty', dirty);
  }

  private refreshMarks_(preview = this.preview_) {
    for (const mark of Array.from(preview.querySelectorAll<HTMLElement>('.annotation-mark'))) {
      const id = mark.dataset.annotation!;
      const m = markOf(id === this.opening_ ? undefined : this.annotations_.get(id));
      mark.textContent = m.label;
      mark.dataset.state = m.state;
    }
  }

  private async load_(ids: string[]) {
    for (const id of ids) {
      this.loading_.add(id);
    }
    try {
      for (const e of await fetchAnnotations(ids)) {
        // 読みに行くのは Map に無い entity だけなので、応答までに Map に入ったものは、引き出しで開いたときに
        // 読み直した値か、その後に保存した値で、こちらより新しい。古い応答で上書きしない。
        if (this.annotations_.has(e.entityID)) {
          continue;
        }
        this.annotations_.set(e.entityID, { type: e.type, annotation: e.annotation });
      }
    } catch (e) {
      // 読めなかった id は Map に入らないので、次にプレビューを描き直したときに読み直す
      console.error(e);
      showToast(`注釈を読めませんでした: ${describeError(e)}`, { key: kLoadToastKey });
    } finally {
      for (const id of ids) {
        this.loading_.delete(id);
      }
    }
    this.refreshMarks_();
  }
}

// 項目の入力欄を、項目の種類（kKinds）から組み立てる。
function makeInput(field: AnnotationField, value: AnnotationValues[AnnotationField]): Input {
  const kind = kKinds[field];
  // リストの欄は「なし」のチェックを、集合の欄は値ごとのチェックを別の label で持つので、行を label にしない
  // （label は入れ子にできない）。
  const row = document.createElement(kind.kind === 'list' || kind.kind === 'set' ? 'div' : 'label');
  row.classList.add('annotation-field');
  const name = document.createElement('span');
  name.classList.add('annotation-label');
  name.textContent = kLabels[field];
  row.appendChild(name);
  const input: Input = { elem: row, touched: false, read: () => value };
  const touch = () => { input.touched = true; };
  switch (kind.kind) {
    case 'enum': {
      // 「（未入力）」は null。
      const select = document.createElement('select');
      select.appendChild(new Option('（未入力）', ''));
      for (const v of kind.values) {
        select.appendChild(new Option(v, v));
      }
      select.value = (value as string | null) ?? '';
      select.addEventListener('change', touch);
      input.read = () => select.value === '' ? null : select.value as AnnotationValues[AnnotationField];
      input.writeDraft = value => {
        select.value = value as string;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      };
      row.appendChild(select);
      break;
    }
    case 'string': {
      // 空欄は null（未入力）。読んだ値が '' なら、触らない限り '' のまま送る。
      let text: HTMLInputElement | HTMLTextAreaElement;
      if (kind.rows === undefined) {
        text = document.createElement('input');
        text.type = 'text';
      } else {
        text = document.createElement('textarea');
        text.rows = kind.rows;
      }
      text.value = (value as string | null) ?? '';
      text.placeholder = value === '' ? '（空の文字列）' : '（未入力）';
      text.addEventListener('input', () => {
        touch();
        text.placeholder = '（未入力）';
      });
      input.read = () => text.value.length === 0 ? null : text.value;
      input.writeDraft = value => {
        text.value = value as string;
        text.dispatchEvent(new Event('input', { bubbles: true }));
      };
      row.appendChild(text);
      break;
    }
    case 'list': {
      // カンマ区切り。「なし（空のリスト）」なら []、欄が空でチェックも無ければ null（未入力）。
      const list = value as string[] | null;
      const box = document.createElement('div');
      box.classList.add('annotation-list');
      const text = document.createElement('input');
      text.type = 'text';
      text.placeholder = '（未入力）カンマ区切り';
      text.value = list === null ? '' : list.join(', ');
      const empty = document.createElement('label');
      empty.classList.add('annotation-empty');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = list !== null && list.length === 0;
      text.disabled = check.checked;
      empty.appendChild(check);
      empty.appendChild(document.createTextNode('なし（空のリスト）'));
      // 欄の今の値。「なし」なら空のリスト。
      const items = () => check.checked ? [] : splitList(text.value);
      text.addEventListener('input', touch);
      check.addEventListener('change', () => {
        touch();
        text.disabled = check.checked;
      });
      input.read = () => {
        const list = items();
        return list.length === 0 && !check.checked ? null : list;
      };
      input.writeDraft = value => {
        const list = value as string[];
        text.value = list.join(', ');
        check.checked = list.length === 0;
        check.dispatchEvent(new Event('change', { bubbles: true }));
      };
      box.appendChild(text);
      box.appendChild(empty);
      if (kind.suggestions === undefined) {
        row.appendChild(box);
        break;
      }
      const column = document.createElement('div');
      column.classList.add('annotation-list-column');
      const suggestions = document.createElement('div');
      suggestions.classList.add('annotation-suggestions');
      const buttons: HTMLButtonElement[] = [];
      // 候補のボタンの押された見た目を、欄の今の値に合わせる。
      const refresh = () => {
        const list = items();
        for (const b of buttons) {
          b.setAttribute('aria-pressed', String(list.includes(b.value)));
        }
      };
      // 「なし」から候補のボタンで足したか。ボタンで外して空に戻ったら「なし」に戻し、[] を黙って null にしない。
      // 欄や「なし」を手で触ったら忘れる。
      let fromEmpty = false;
      text.addEventListener('input', (e) => {
        if (e.isTrusted) {
          fromEmpty = false;
        }
        refresh();
      });
      check.addEventListener('change', () => {
        fromEmpty = false;
        refresh();
      });
      for (const v of kind.suggestions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.value = v;
        b.textContent = v;
        // 押すと欄の値に足す（あれば、重なっているものも含めて外す）。足すときは「なし」のチェックを外す。
        b.addEventListener('click', () => {
          let list = items();
          if (list.includes(v)) {
            list = list.filter((x) => x !== v);
          } else {
            fromEmpty ||= check.checked;
            list.push(v);
          }
          check.checked = list.length === 0 && fromEmpty;
          text.disabled = check.checked;
          text.value = list.join(', ');
          // 手で書いたときと同じく input を起こし、触った印・ボタンの見た目・引き出しの未保存の判定を更新する。
          text.dispatchEvent(new Event('input', { bubbles: true }));
        });
        buttons.push(b);
        suggestions.appendChild(b);
      }
      refresh();
      column.appendChild(box);
      column.appendChild(suggestions);
      row.appendChild(column);
      break;
    }
    case 'set': {
      // 値ごとのチェック。どれも付いていなければ null（未入力）。
      const set = value as string[] | null;
      const box = document.createElement('div');
      box.classList.add('annotation-set');
      const checks: HTMLInputElement[] = [];
      for (const v of kind.values) {
        const label = document.createElement('label');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.value = v;
        check.checked = set !== null && set.includes(v);
        check.addEventListener('change', touch);
        checks.push(check);
        label.appendChild(check);
        label.appendChild(document.createTextNode(v));
        box.appendChild(label);
      }
      input.read = () => {
        const list = checks.filter((c) => c.checked).map((c) => c.value);
        return (list.length === 0 ? null : list) as AnnotationValues[AnnotationField];
      };
      input.writeDraft = value => {
        const methods = value as protocol.AnnotationMethod[];
        for (const check of checks) {
          check.checked = methods.includes(check.value as protocol.AnnotationMethod);
        }
        touch();
        row.dispatchEvent(new Event('change', { bubbles: true }));
      };
      row.appendChild(box);
      break;
    }
    case 'checkbox': {
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = value === true;
      check.addEventListener('change', touch);
      input.read = () => check.checked;
      row.appendChild(check);
      break;
    }
  }
  return input;
}

// materials を書けるのは methods に draw を含むときだけ（protocol.canHaveMaterials。サーバーも同じ条件で弾く）。
// draw が無い間は materials の欄を無効にする。ただし値が入っているときは、空にできるよう無効にせず、
// そのままでは保存できないことを出す（無効にして値を黙って捨てない）。
function linkMaterials(methods: Input, materials: Input) {
  const fieldset = document.createElement('fieldset');
  fieldset.classList.add('annotation-fieldset');
  materials.elem.replaceWith(fieldset);
  fieldset.appendChild(materials.elem);
  const warning = document.createElement('div');
  warning.classList.add('annotation-warning');
  warning.textContent = 'methods に draw が無いので、materials を空にしないと保存できません';
  fieldset.appendChild(warning);
  const update = () => {
    const allowed = protocol.canHaveMaterials(methods.read() as protocol.AnnotationMethod[] | null);
    const filled = materials.read() !== null;
    fieldset.disabled = !allowed && !filled;
    warning.hidden = allowed || !filled;
  };
  methods.elem.addEventListener('change', update);
  fieldset.addEventListener('input', update);
  fieldset.addEventListener('change', update);
  update();
}
