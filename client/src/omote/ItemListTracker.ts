import * as analytics from './Analytics';

// 面積のこの割合が画面に入っていたら「画面に入った」とする(IAB の広告の viewability と同じ)。
const kViewableRatio = 0.5;
// 続けてこの時間画面に入っていたら「見せた」とする(歯車の MomentsTracker と同じ 1 秒)。
const kImpressionAfterMs = 1000;

// 一覧 1 つの、この表示で見せた moment。
type ListState = {
  list: analytics.MomentItemList;
  // 見せたが、まだ view_item_list で送っていない moment(パスごとに)。
  unsent: Map<string, analytics.MomentItem>;
  // 送った moment のパス。同じ moment は表示ごとに 1 回だけ送る。
  sentPaths: Set<string>;
};

/**
 * ページの 1 回の表示で、本文の一覧(pickup など)のどの moment を見せ、どれを開いたかを数える。
 * 表示のたびに Page が作り、離れたら end する。
 *
 * 一覧は、目印の属性を付けた HTML なら何でもよい。一覧を足すときは、テンプレートに属性を付けるだけでよい。
 *
 *   <ul data-item-list-id="pickup" data-item-list-name="えらんだ絵" data-nav-via="item_list">
 *     <li><a href="/2024/11/14/13:18:23/" data-item-id="/2024/11/14/13:18:23/" data-item-name="題">…</a></li>
 *
 * 面積の半分以上が、タブが前面にある間に 1 秒続けて画面に入った moment を「見せた」とし、開いた moment は
 * 時間に関わらず含める(歯車と同じ。そうしないとクリック率が 1 を超える)。送るのは flush のとき
 * (engagement の終わりと、開いたとき)。
 *
 * moment は、一覧の中のリンク(<a>)そのものに data-item-id と data-item-name を付ける。開いたことは、その
 * リンクのクリックで数える(Page.onClick_)。
 */
export default class ItemListTracker {
  private readonly lists_: Map<string, ListState>;
  private readonly observer_: IntersectionObserver;
  // いまビューポートに入っている(面積の半分以上の) moment のリンク。タブが前面に戻ったとき、これらの 1 秒を数え直す
  // (IntersectionObserver は、タブが前面に戻っても知らせない)。
  private readonly momentsInViewport_: Set<Element>;
  // ビューポートに入ってから kImpressionAfterMs たつのを待っている moment のリンクの、タイマーの ID。タブが隠れている間は持たない。
  private readonly impressionTimerIDs_: Map<Element, number>;
  private readonly visibilityListener_: () => void;
  constructor(content: HTMLElement) {
    this.lists_ = new Map();
    this.momentsInViewport_ = new Set();
    this.impressionTimerIDs_ = new Map();
    this.observer_ = new IntersectionObserver(entries => this.onIntersection_(entries), { threshold: kViewableRatio });
    for (const link of Array.from(content.querySelectorAll<HTMLElement>('[data-item-list-id] [data-item-id]'))) {
      this.observer_.observe(link);
    }
    this.visibilityListener_ = this.onVisibilityChange_.bind(this);
    document.addEventListener('visibilitychange', this.visibilityListener_, false);
  }

  /** 見せたが、まだ送っていない moment を、一覧ごとに view_item_list で送る。 */
  flush() {
    for (const state of this.lists_.values()) {
      if (state.unsent.size === 0) {
        continue;
      }
      analytics.viewMomentList(state.list, [...state.unsent.values()]);
      for (const path of state.unsent.keys()) {
        state.sentPaths.add(path);
      }
      state.unsent.clear();
    }
  }

  /**
   * 一覧の moment のリンク(data-item-id の付いた <a>)が開かれた。見せたことにして、まだ送っていない分を
   * view_item_list で送ってから、select_item を送る。一覧の moment のリンクでなければ何もしない。
   */
  open(link: Element, input: analytics.PointerInput) {
    const found = this.listedMomentOf_(link);
    if (found === null) {
      return;
    }
    this.markImpressed_(found.state, found.moment);
    this.flush();
    analytics.selectMoment(found.state.list, found.moment, input);
  }

  /** 離れたときに呼ぶ。見張りとタイマーを止める。何も送らない(送るのは flush)。 */
  end() {
    this.observer_.disconnect();
    document.removeEventListener('visibilitychange', this.visibilityListener_, false);
    this.momentsInViewport_.clear();
    this.clearImpressionTimers_();
  }

  private onIntersection_(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      this.clearImpressionTimer_(entry.target);
      if (entry.isIntersecting && entry.intersectionRatio >= kViewableRatio) {
        this.momentsInViewport_.add(entry.target);
        this.startImpressionTimer_(entry.target);
      } else {
        this.momentsInViewport_.delete(entry.target);
      }
    }
  }

  // タブが隠れている間は、画面に入っていても見られていないので数えない。前面に戻ったら、画面に入っている
  // moment の 1 秒を、そこから数え直す。
  private onVisibilityChange_() {
    this.clearImpressionTimers_();
    for (const link of this.momentsInViewport_) {
      this.startImpressionTimer_(link);
    }
  }

  private startImpressionTimer_(link: Element) {
    if (document.visibilityState === 'hidden') {
      return;
    }
    this.impressionTimerIDs_.set(link, window.setTimeout(() => {
      this.impressionTimerIDs_.delete(link);
      const found = this.listedMomentOf_(link);
      if (found !== null) {
        this.markImpressed_(found.state, found.moment);
      }
    }, kImpressionAfterMs));
  }

  private clearImpressionTimer_(link: Element) {
    const id = this.impressionTimerIDs_.get(link);
    if (id !== undefined) {
      window.clearTimeout(id);
      this.impressionTimerIDs_.delete(link);
    }
  }

  private clearImpressionTimers_() {
    for (const id of this.impressionTimerIDs_.values()) {
      window.clearTimeout(id);
    }
    this.impressionTimerIDs_.clear();
  }

  private markImpressed_(state: ListState, moment: analytics.MomentItem) {
    if (!state.sentPaths.has(moment.path)) {
      state.unsent.set(moment.path, moment);
    }
  }

  // 一覧の moment のリンクの、一覧の状態と moment を返す。その一覧の ListState がまだ無ければ作る。
  // 属性が足りなければ null。
  private listedMomentOf_(link: Element): { state: ListState, moment: analytics.MomentItem } | null {
    const listElement = link.closest<HTMLElement>('[data-item-list-id]');
    if (!(link instanceof HTMLElement) || listElement === null) {
      return null;
    }
    const id = listElement.dataset['itemListId'];
    const name = listElement.dataset['itemListName'];
    const path = link.dataset['itemId'];
    const title = link.dataset['itemName'];
    if (id === undefined || name === undefined || path === undefined || title === undefined) {
      return null;
    }
    let state = this.lists_.get(id);
    if (state === undefined) {
      state = { list: { id, name }, unsent: new Map(), sentPaths: new Set() };
      this.lists_.set(id, state);
    }
    return { state, moment: { path, title } };
  }
}
