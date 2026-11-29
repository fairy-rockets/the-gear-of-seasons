// YouTube の IFrame API(https://developers.google.com/youtube/iframe_api_reference)を読み込む。
// 型は、使う分だけを宣言する。

/** 再生の状態(onStateChange の data)。 */
export const kYouTubePlayerState = {
  ended: 0,
  playing: 1,
  paused: 2,
  buffering: 3,
} as const;

/** 用意のできた(onReady の後の)プレイヤー。 */
export type YouTubePlayer = {
  getCurrentTime(): number;
  getDuration(): number;
};

export type YouTubeStateChange = {
  data: number;
  target: YouTubePlayer;
};

export type YouTubeIframeAPI = {
  /** API が使えるようになったら(もうなっていれば、すぐに)f を呼ぶ。 */
  ready(f: () => void): void;
  Player: new (iframe: HTMLIFrameElement, options: {
    events: { onStateChange: (ev: YouTubeStateChange) => void };
  }) => unknown;
};

declare global {
  interface Window {
    YT?: YouTubeIframeAPI;
  }
}

const kIframeAPIURL = 'https://www.youtube.com/iframe_api';

let loading_: Promise<YouTubeIframeAPI> | null = null;

/**
 * IFrame API を読み込む。何度呼んでも、読み込むのは 1 回だけ。読み込めなかったら(広告ブロックなど)reject し、
 * 読み込み直さない。
 *
 * 待つのは window.onYouTubeIframeAPIReady ではなく YT.ready にする。onYouTubeIframeAPIReady は 1 回しか呼ばれず、
 * ほかのコード(GA の拡張計測の「動画エンゲージメント」など)が先に iframe_api を読み込んでいると、
 * 後から読み込んだ iframe_api は何もしないので、いつまでも呼ばれない。後から上書きされても呼ばれない。
 */
export function loadYouTubeIframeAPI(): Promise<YouTubeIframeAPI> {
  if (loading_ === null) {
    loading_ = new Promise((resolve, reject) => {
      const whenReady = () => {
        const api = window.YT!;
        api.ready(() => resolve(api));
      };
      // ほかのコードが読み込んだ(読み込んでいる)なら、それを使う。
      if (window.YT?.ready !== undefined) {
        whenReady();
        return;
      }
      const script = document.createElement('script');
      script.src = kIframeAPIURL;
      script.async = true;
      script.addEventListener('load', whenReady);
      script.addEventListener('error', () => reject(new Error(`failed to load ${kIframeAPIURL}`)));
      document.head.appendChild(script);
    });
  }
  return loading_;
}
