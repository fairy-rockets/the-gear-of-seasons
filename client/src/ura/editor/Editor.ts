import AnnotationDrawer from './AnnotationDrawer';
import Preview from './Preview';
import * as protocol from '../../protocol';
import { describeError, describeResponseError, dismissToast, showToast } from './Toast';

const kPreviewToastKey = 'preview';

export default class Editor {
  private readonly title_: HTMLInputElement;
  private readonly date_: HTMLInputElement;
  private readonly subjectMonthDay_: HTMLInputElement;
  private readonly author_: HTMLSelectElement;
  private readonly status_: HTMLSelectElement;
  private readonly tier_: HTMLSelectElement;
  private readonly series_: HTMLInputElement;
  private readonly text_: HTMLTextAreaElement;
  private readonly intent_: HTMLTextAreaElement;
  private readonly save_: HTMLButtonElement;
  private readonly delete_: HTMLButtonElement;
  private originalDate_: string;
  private readonly fields_: (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[];
  private savedValues_: string[];
  private guarding_: boolean;
  private readonly beforeUnload_ = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
  };
  private readonly onChangeEventListener_: () => void;
  private preview_: Preview | null;
  private drawer_: AnnotationDrawer | null;
  private changeId_: number | null;
  // moment の SAVE・削除の通信中か。その間、注釈の引き出しは開かず、保存もしない。
  private busy_: boolean;
  executePreviewUpdater_: () => void;
  onSaveEventListener_: () => void;
  onDeleteEventListener_: () => void;
  constructor(title: HTMLInputElement, date: HTMLInputElement, subjectMonthDay: HTMLInputElement, author: HTMLSelectElement, status: HTMLSelectElement, tier: HTMLSelectElement, series: HTMLInputElement, text: HTMLTextAreaElement, intent: HTMLTextAreaElement, save: HTMLButtonElement, del: HTMLButtonElement) {
    this.title_ = title;
    this.date_ = date;
    this.subjectMonthDay_ = subjectMonthDay;
    this.author_ = author;
    this.status_ = status;
    this.tier_ = tier;
    this.series_ = series;
    this.text_ = text;
    this.intent_ = intent;
    this.save_ = save;
    this.delete_ = del;
    this.originalDate_ = date.value;
    this.fields_ = [title, date, subjectMonthDay, author, status, tier, series, text, intent];
    this.savedValues_ = this.formValues_();
    this.guarding_ = false;
    this.onChangeEventListener_ = this.onChange_.bind(this);
    this.preview_ = null;
    this.drawer_ = null;
    this.changeId_ = null;
    this.busy_ = false;
    this.executePreviewUpdater_ = this.executePreviewUpdate_.bind(this);
    this.onSaveEventListener_ = this.onSave_.bind(this);
    this.onDeleteEventListener_ = this.onDelete_.bind(this);
  }

  init(preview: Preview, drawer: AnnotationDrawer) {
    this.preview_ = preview;
    this.drawer_ = drawer;
    this.text_.addEventListener('input', this.onChangeEventListener_);
    this.title_.addEventListener('input', this.onChangeEventListener_);
    this.date_.addEventListener('input', this.onChangeEventListener_);
    // 歯車での位置だけに使うので、本文プレビューの更新は不要。
    this.subjectMonthDay_.addEventListener('input', () => this.updateUnsavedChanges());
    this.author_.addEventListener('change', this.onChangeEventListener_);
    this.status_.addEventListener('change', this.onChangeEventListener_);
    this.tier_.addEventListener('change', this.onChangeEventListener_);
    this.series_.addEventListener('input', this.onChangeEventListener_);
    // 意図はプレビューに出ないので、未保存の判定だけを更新する。
    this.intent_.addEventListener('input', () => this.updateUnsavedChanges());
    this.save_.addEventListener('click', this.onSaveEventListener_);
    this.delete_.addEventListener('click', this.onDeleteEventListener_);
    window.addEventListener('keydown', (event: KeyboardEvent) => {
      const macMeta = (event.metaKey && !event.ctrlKey);
      const winMeta = (!event.metaKey && event.ctrlKey);
      if (event.key === 's' && (macMeta || winMeta)) { // Ctrl + S / Cmd + S
        // 注釈の引き出しが開いていれば、注釈を保存する。引き出しは SAVE ボタンのある列を覆うので、
        // いま押せる保存ボタンを押すのと同じにする。
        if (this.drawer_!.isOpen()) {
          window.setTimeout(() => this.drawer_!.save(), 0);
        } else {
          window.setTimeout(this.onSaveEventListener_, 0);
        }
        event.preventDefault();
        return false;
      }
      return true;
    });
    // reload対策
    if(this.text_.value.length > 0 || this.title_.value.length > 0) {
      this.onChange_();
    }
    this.delete_.disabled = location.pathname === '/new';
    this.save_.disabled = true;
  }

  private onChange_() {
    this.updateUnsavedChanges();
    if(!!this.changeId_) {
      return;
    }
    this.changeId_ = window.setTimeout(this.executePreviewUpdater_, 500);
  }

  isBusy(): boolean {
    return this.busy_;
  }

  private setBusy_(busy: boolean) {
    this.busy_ = busy;
    this.drawer_!.onEditorBusyChanged();
    this.updateUnsavedChanges();
  }

  private formValues_(): string[] {
    return this.fields_.map((field) => field.value);
  }

  private hasUnsavedMoment_(): boolean {
    return this.formValues_().some((value, i) => value !== this.savedValues_[i]);
  }

  // moment と注釈は別々に保存する。未保存の入力や、保存・削除・下書き生成の通信がある間だけ守る。
  updateUnsavedChanges() {
    const guard = this.hasUnsavedMoment_() || this.busy_ ||
      (this.drawer_ !== null && (this.drawer_.hasUnsavedChanges() || this.drawer_.isBusy()));
    if (guard !== this.guarding_) {
      if (guard) {
        window.addEventListener('beforeunload', this.beforeUnload_);
      } else {
        window.removeEventListener('beforeunload', this.beforeUnload_);
      }
      this.guarding_ = guard;
    }
    const busy = this.busy_ || (this.drawer_ !== null && this.drawer_.isBusy());
    this.save_.disabled = busy || !this.hasUnsavedMoment_();
    this.delete_.disabled = busy || this.originalDate() === null;
  }

  // 開いている moment の、保存されている日時。新規なら null。
  originalDate(): string | null {
    return this.originalDate_.length > 0 ? this.originalDate_ : null;
  }

  annotationDraftContext(): Pick<protocol.Annotation.Draft.Request, 'title' | 'body'> {
    return { title: this.title_.value, body: this.text_.value };
  }

  private momentFields_(): protocol.Moment.Preview.Request {
    return {
      title: this.title_.value,
      date: this.date_.value.length > 0 ? this.date_.value : null,
      author: this.author_.value,
      text: this.text_.value,
      status: this.status_.value as protocol.MomentStatus,
      tier: this.tier_.value as protocol.MomentTier,
      // カンマ区切り。前後の空白と、空の要素は落とす。
      series: this.series_.value.split(',').map((s) => s.trim()).filter((s) => s.length > 0),
      // 空欄は未入力（null）。
      intent: this.intent_.value.length > 0 ? this.intent_.value : null,
    };
  }

  private async onSave_() {
    if (this.busy_ || this.drawer_!.isBusy()) {
      return;
    }
    const submitted = this.formValues_();
    this.changeId_ = null;
    const moment: protocol.Moment.Save.Request = {
      ...this.momentFields_(),
      originalDate: this.originalDate(),
      subjectMonthDay: subjectMonthDayForRequest(this.subjectMonthDay_.value),
    };
    let result: protocol.Moment.Save.Response;
    this.setBusy_(true);
    try {
      const r = await fetch('/save', {
        method: 'POST',
        body: JSON.stringify(moment),
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        }});
      if (!r.ok) {
        throw new Error(await describeResponseError(r));
      }
      result = await r.json() as protocol.Moment.Save.Response;
    } catch (e) {
      // 失敗したときは画面の状態（日付・ステータス・SAVEボタンなど）を変えない
      console.error(e);
      showToast(`保存に失敗しました: ${describeError(e)}`);
      return;
    } finally {
      this.setBusy_(false);
    }
    const unchanged = this.formValues_().every((value, i) => value === submitted[i]);
    const iDate = this.fields_.indexOf(this.date_);
    const iStatus = this.fields_.indexOf(this.status_);
    // 応答の日時・ステータスは、送信後にその欄を編集していなければ反映する。
    if (this.date_.value === submitted[iDate]) {
      this.date_.value = result.date;
    }
    if (this.status_.value === submitted[iStatus]) {
      this.status_.value = result.status;
    }
    submitted[iDate] = result.date;
    submitted[iStatus] = result.status;
    this.savedValues_ = submitted;
    this.originalDate_ = result.date;
    this.updateUnsavedChanges();
    if (unchanged) {
      dismissToast(kPreviewToastKey);
      this.preview_!.onChange(result.body);
    } else {
      this.executePreviewUpdate_();
    }
    history.replaceState(null, moment.title, result.path);
  }

  private async onDelete_() {
    if (this.busy_ || this.drawer_!.isBusy() || this.originalDate() === null) {
      return;
    }
    const message = this.hasUnsavedMoment_() || this.drawer_!.hasUnsavedChanges()
      ? '保存していない入力を捨てて、本当に削除する？' : '本当に削除する？';
    if (!confirm(message)) {
      return;
    }
    const req: protocol.Moment.Delete.Request = {
      date: this.originalDate()!,
    };
    let reply: protocol.Moment.Delete.Response;
    this.setBusy_(true);
    try {
      const r = await fetch('/delete', {
        method: 'POST',
        body: JSON.stringify(req),
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json'
        }});
      if (!r.ok) {
        throw new Error(await describeResponseError(r));
      }
      reply = await r.json() as protocol.Moment.Delete.Response;
    } catch (e) {
      console.error(e);
      showToast(`削除に失敗しました: ${describeError(e)}`);
      this.setBusy_(false);
      return;
    }
    // 成功したら一覧へ移るので、通信中のまま（引き出しを開かせない）にする。
    window.removeEventListener('beforeunload', this.beforeUnload_);
    window.location.href = `/moments/?year=${reply.year}`;
  }

  private async executePreviewUpdate_() {
    this.changeId_ = null;
    const moment = this.momentFields_();
    let body: string;
    try {
      const r = await fetch('/preview', {
        method: 'POST',
        body: JSON.stringify(moment),
        headers: {
          'Accept': 'text/html',
          'Content-Type': 'application/json'
        }});
      if (!r.ok) {
        throw new Error(await describeResponseError(r));
      }
      body = await r.text();
    } catch (e) {
      // 入力のたびに走るので、トーストは 1 つだけ出したままにして本文を差し替える。直前の正しいプレビューを残す
      console.error(e);
      showToast(`プレビューを更新できません: ${describeError(e)}`, { key: kPreviewToastKey, sticky: true });
      return;
    }
    dismissToast(kPreviewToastKey);
    this.preview_!.onChange(body);
  }

  // 本文の欄にフォーカスを移す。
  focusText() {
    this.text_.focus();
  }

  onUpload(embeds: string[]) {
    const embedsString = embeds.join('\n\n');
    const value = this.text_.value;
    const hasSelection = this.text_.selectionStart !== null && this.text_.selectionStart !== undefined;
    // 選択している範囲（無ければ末尾）を、挿入する文字列で置き換える。
    const startPos = hasSelection ? this.text_.selectionStart : value.length;
    const endPos = hasSelection ? this.text_.selectionEnd : value.length;
    const inserted = hasSelection ? embedsString : '\n' + embedsString;
    // value への代入は undo の履歴を消すので、execCommand で挿入して Ctrl+Z で戻せるようにする。
    // 挿入すると input が起き、未保存の判定とプレビューの更新の予約が走る。
    this.text_.focus();
    this.text_.setSelectionRange(startPos, endPos);
    if (!document.execCommand('insertText', false, inserted)) {
      // execCommand が使えないときは、value に代入してカーソルを挿入した文字列の直後に置き直す。
      this.text_.value = value.substring(0, startPos) + inserted + value.substring(endPos);
      const caret = startPos + inserted.length;
      this.text_.setSelectionRange(caret, caret);
    }
    this.updateUnsavedChanges();
    // input で予約されたプレビューの更新は取り消し、すぐに更新する（二重に /preview を送らない）。
    if (this.changeId_ !== null) {
      window.clearTimeout(this.changeId_);
    }
    this.executePreviewUpdate_();
  }
}


function subjectMonthDayForRequest(value: string): string | null {
  const input = value.trim();
  if (input === '') {
    return null;
  }
  const parts = /^(\d{1,2})\/(\d{1,2})$/.exec(input);
  // 書式や暦の検証はサーバーが行う。不正な入力も送ってエラーを表示する。
  return parts === null ? input : `${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
}
