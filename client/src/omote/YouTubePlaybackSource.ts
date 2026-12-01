/// <reference types="youtube" />
import * as analytics from './Analytics';
import MediaPlaybackTracker from './MediaPlaybackTracker';

// 型は @types/youtube の YT 名前空間(https://developers.google.com/youtube/iframe_api_reference)。
// YT は iframe_api が window に置くので、読み込むまでは無い。
declare global {
  interface Window {
    YT?: typeof YT;
  }
  namespace YT {
    // API が使えるようになったら(もうなっていれば、すぐに)f を呼ぶ。Google の文書と @types/youtube には無いが、
    // iframe_api が定義している(onYouTubeIframeAPIReady と違い、何度でも、後から呼んでも f が呼ばれる)。
    function ready(f: () => void): void;
  }
}

const kIFrameAPIURL = 'https://www.youtube.com/iframe_api';

// 再生している間、この間隔で再生位置を読む(IFrame API には、再生位置が進んだことを知らせるイベントが無い)。
const kPollIntervalMs = 1000;

let iFrameAPIPromise: Promise<typeof YT> | null = null;

/**
 * IFrame API を読み込む。何度呼んでも、読み込むのは 1 回だけ。読み込めなかったら(広告ブロックなど)reject し、
 * 読み込み直さない。
 *
 * 待つのは window.onYouTubeIframeAPIReady ではなく YT.ready にする。onYouTubeIframeAPIReady は 1 回しか呼ばれない。
 * ほかのコード(GA の拡張計測の「動画エンゲージメント」など)が先に iframe_api を読み込んでいると、後から読み込んだ
 * iframe_api は何もしないので、こちらの関数は呼ばれない。ほかのコードが後から onYouTubeIframeAPIReady を
 * 上書きしたときも、こちらの関数は呼ばれない。
 */
function loadIFrameAPI(): Promise<typeof YT> {
  if (iFrameAPIPromise === null) {
    iFrameAPIPromise = new Promise((resolve, reject) => {
      const resolveWhenReady = () => {
        const api = window.YT;
        // 読み込めたのに YT.ready が無いのは、広告ブロックが中身の無いスクリプトを返したときなど。
        // 読み込めなかったときと同じく reject する。
        if (api?.ready === undefined) {
          reject(new Error(`${kIFrameAPIURL} did not define YT.ready`));
          return;
        }
        api.ready(() => resolve(api));
      };
      // ほかのコードが読み込んだ(読み込んでいる)なら、それを使う。
      if (window.YT?.ready !== undefined) {
        resolveWhenReady();
        return;
      }
      const script = document.createElement('script');
      script.src = kIFrameAPIURL;
      script.async = true;
      script.addEventListener('load', resolveWhenReady);
      script.addEventListener('error', () => reject(new Error(`failed to load ${kIFrameAPIURL}`)));
      document.head.appendChild(script);
    });
  }
  return iFrameAPIPromise;
}

/**
 * ページの 1 回の表示で、本文の YouTube の動画の再生を MediaPlaybackTracker に伝える。
 * 表示のたびに Page が作り、離れたら end する。
 *
 * IFrame API のプレイヤーは、DOM から外れて読み込み直した iframe とはつながり直せず、同じ iframe に
 * 新しいプレイヤーを付けても動かない(戻る・進むで付け直すと、どちらでも状態が届かなくなる)。
 * そこで、作るたびに iframe を複製して入れ替え、新しい iframe に新しいプレイヤーを付ける。
 * 入れ替えは、本文を表示した直後(iframe が読み込み始めたばかりで、まだ再生されていない)に、API を待たずに行う。
 * player.destroy() は iframe ごと消すので呼ばない。
 */
export default class YouTubePlaybackSource {
  private readonly tracker_: MediaPlaybackTracker;
  // 再生している間の、再生位置を読むタイマーの ID(setInterval の戻り値。プレイヤーごと)。
  private readonly pollIntervalIDs_: Map<YT.Player, number>;
  private ended_: boolean;
  constructor(content: HTMLElement, tracker: MediaPlaybackTracker) {
    this.tracker_ = tracker;
    this.pollIntervalIDs_ = new Map();
    this.ended_ = false;
    const iframes = Array.from(content.querySelectorAll<HTMLIFrameElement>('iframe.embed.external.youtube')).map(old => {
      const fresh = old.cloneNode(false) as HTMLIFrameElement;
      old.replaceWith(fresh);
      return fresh;
    });
    if (iframes.length === 0) {
      return;
    }
    loadIFrameAPI().then(api => {
      if (this.ended_) {
        return;
      }
      for (const iframe of iframes) {
        const entity = iframe.dataset['entity'];
        if (entity === undefined) {
          continue;
        }
        const media: analytics.PlayedMedia = { entity, mediaType: 'video', platform: 'youtube' };
        new api.Player(iframe, { events: { onStateChange: ev => this.onStateChange_(media, ev) } });
      }
    }, () => {
      // 読み込めなければ、YouTube の再生は数えない。
    });
  }

  /** 離れたときに呼ぶ。再生位置を読むタイマーを止め、その後に届く状態は捨てる。何も送らず、動画も止めない。 */
  end() {
    this.ended_ = true;
    for (const id of this.pollIntervalIDs_.values()) {
      window.clearInterval(id);
    }
    this.pollIntervalIDs_.clear();
  }

  private onStateChange_(media: analytics.PlayedMedia, ev: YT.OnStateChangeEvent) {
    if (this.ended_) {
      return;
    }
    const player = ev.target;
    const id = this.pollIntervalIDs_.get(player);
    if (id !== undefined) {
      window.clearInterval(id);
      this.pollIntervalIDs_.delete(player);
    }
    // 止めている間やバッファ中は読まない(止めたまま位置を動かしたものは、再生していないので数えない)。
    if (ev.data === YT.PlayerState.PLAYING) {
      this.tracker_.started(media);
      this.readPosition_(media, player);
      this.pollIntervalIDs_.set(player, window.setInterval(() => this.readPosition_(media, player), kPollIntervalMs));
    } else if (ev.data === YT.PlayerState.ENDED) {
      this.tracker_.ended(media);
    }
  }

  private readPosition_(media: analytics.PlayedMedia, player: YT.Player) {
    const duration = player.getDuration();
    if (Number.isFinite(duration) && duration > 0) {
      this.tracker_.reached(media, player.getCurrentTime() / duration);
    }
  }
}
