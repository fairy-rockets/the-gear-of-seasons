import * as analytics from './Analytics';
import MediaPlaybackTracker from './MediaPlaybackTracker';
import { kYouTubePlayerState, loadYouTubeIframeAPI, YouTubePlayer, YouTubeStateChange } from './YouTubeIframeAPI';

// 再生している間、この間隔で再生位置を読む(IFrame API には、再生位置が進んだことを知らせるイベントが無い)。
const kPollIntervalMs = 1000;

/**
 * ページの 1 回の表示で、本文の YouTube の動画の再生を MediaPlaybackTracker に伝える。
 * 表示のたびに Page が作り、離れたら stop する。
 *
 * IFrame API のプレイヤーは、DOM から外れて読み込み直した iframe とはつながり直せず、同じ iframe に
 * 新しいプレイヤーを付けても動かない(戻る・進むで付け直すと、どちらでも状態が届かなくなる)。
 * そこで、作るたびに iframe を複製して入れ替え、新しい iframe に新しいプレイヤーを付ける。
 * 入れ替えは、本文を表示した直後(iframe が読み込み始めたばかりで、まだ再生されていない)に、API を待たずに行う。
 */
export default class YouTubePlayback {
  private readonly tracker_: MediaPlaybackTracker;
  // 再生している間の、再生位置を読むタイマー(プレイヤーごと)。
  private readonly pollTimers_: Map<YouTubePlayer, number>;
  private stopped_: boolean;
  constructor(content: HTMLElement, tracker: MediaPlaybackTracker) {
    this.tracker_ = tracker;
    this.pollTimers_ = new Map();
    this.stopped_ = false;
    const iframes = Array.from(content.querySelectorAll<HTMLIFrameElement>('iframe.embed.external.youtube')).map(old => {
      const fresh = old.cloneNode(false) as HTMLIFrameElement;
      old.replaceWith(fresh);
      return fresh;
    });
    if (iframes.length === 0) {
      return;
    }
    loadYouTubeIframeAPI().then(api => {
      if (this.stopped_) {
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

  /** 離れたときに呼ぶ。タイマーを止め、その後に届く状態は捨てる。 */
  stop() {
    this.stopped_ = true;
    for (const timer of this.pollTimers_.values()) {
      window.clearInterval(timer);
    }
    this.pollTimers_.clear();
  }

  private onStateChange_(media: analytics.PlayedMedia, ev: YouTubeStateChange) {
    if (this.stopped_) {
      return;
    }
    const player = ev.target;
    const timer = this.pollTimers_.get(player);
    if (timer !== undefined) {
      window.clearInterval(timer);
      this.pollTimers_.delete(player);
    }
    // 止めている間やバッファ中は読まない(止めたまま位置を動かしたものは、再生していないので数えない)。
    if (ev.data === kYouTubePlayerState.playing) {
      this.tracker_.started(media);
      this.poll_(media, player);
      this.pollTimers_.set(player, window.setInterval(() => this.poll_(media, player), kPollIntervalMs));
    } else if (ev.data === kYouTubePlayerState.ended) {
      this.tracker_.ended(media);
    }
  }

  private poll_(media: analytics.PlayedMedia, player: YouTubePlayer) {
    const duration = player.getDuration();
    if (Number.isFinite(duration) && duration > 0) {
      this.tracker_.reached(media, player.getCurrentTime() / duration);
    }
  }
}
