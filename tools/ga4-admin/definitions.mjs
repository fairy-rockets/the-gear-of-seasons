// omote が GA4 に送るパラメータのうち、GA にカスタム定義として登録するものと、拡張計測の設定。
// パラメータを足す・名前を変えるときは、ここも直す(docs/ANALYTICS.md の "Checking and rollout")。
// 推奨イベントのパラメータ(items・item_list_id など)は GA が定義なしで読むので、ここには入れない。

export const kMeasurementID = 'G-0F6HPJ1L2Y';

// イベントスコープのカスタム ディメンション。表示名はパラメータ名と同じにする。
export const kDimensions = [
  'nav_via',
  'input',
  'leave_method',
  'moment',
  'percent_scrolled',
  'entity',
  'media_type',
  'platform',
  'media_percent',
];

// イベントスコープのカスタム指標。単位は Admin API の MeasurementUnit。
export const kMetrics = [
  { parameterName: 'load_ms', measurementUnit: 'MILLISECONDS' },
  { parameterName: 'gear_ms', measurementUnit: 'MILLISECONDS' },
  { parameterName: 'hover_ms', measurementUnit: 'MILLISECONDS' },
  { parameterName: 'page_ms', measurementUnit: 'MILLISECONDS' },
  { parameterName: 'rotate_mouse_deg', measurementUnit: 'STANDARD' },
  { parameterName: 'rotate_touch_deg', measurementUnit: 'STANDARD' },
  { parameterName: 'rotate_pen_deg', measurementUnit: 'STANDARD' },
  { parameterName: 'rotate_wheel_deg', measurementUnit: 'STANDARD' },
  { parameterName: 'hover_count', measurementUnit: 'STANDARD' },
  { parameterName: 'impression_count', measurementUnit: 'STANDARD' },
  { parameterName: 'max_percent_scrolled', measurementUnit: 'STANDARD' },
  { parameterName: 'media_start_count', measurementUnit: 'STANDARD' },
];

// ウェブ ストリームの拡張計測。ここに無い項目(サイト内検索など)には触らない。
export const kEnhancedMeasurement = {
  // 拡張計測がまるごと止まると、離脱クリックも送られない。
  streamEnabled: true,
  // SPA の page_view は omote が送るので、これが ON だと遷移が二重に数えられる。
  pageChangesEnabled: false,
  // omote の scroll と名前が同じなので、混ざらないようにする。
  scrollsEnabled: false,
  // YouTube の埋め込み(enablejsapi=1)を拾って video_* を送り、media_* と二重に数える。
  videoEngagementEnabled: false,
  // 外のサイトへのリンクは omote からは送らず、これに任せる。
  outboundClicksEnabled: true,
};

// 登録済みのカスタム ディメンションを kDimensions と比べる。
// missing は登録するもの、wrongScope はイベントスコープ以外で同じ名前があるもの(スコープは変えられない)、
// extra は kDimensions に無いもの(報告するだけで、アーカイブはしない)。
export function compareDimensions(existing) {
  const missing = [];
  const wrongScope = [];
  for (const name of kDimensions) {
    const same = existing.filter((d) => d.parameterName === name);
    if (same.some((d) => d.scope === 'EVENT')) {
      continue;
    }
    if (same.length > 0) {
      wrongScope.push(...same);
    } else {
      missing.push(name);
    }
  }
  const extra = existing.filter((d) => !kDimensions.includes(d.parameterName));
  return { missing, wrongScope, extra };
}

// 登録済みのカスタム指標を kMetrics と比べる。wrongUnit は単位を直すもの。
export function compareMetrics(existing) {
  const missing = [];
  const wrongUnit = [];
  for (const metric of kMetrics) {
    const found = existing.find((m) => m.parameterName === metric.parameterName);
    if (found === undefined) {
      missing.push(metric);
    } else if (found.measurementUnit !== metric.measurementUnit) {
      wrongUnit.push({ ...found, expected: metric.measurementUnit });
    }
  }
  const extra = existing.filter((m) => !kMetrics.some((k) => k.parameterName === m.parameterName));
  return { missing, wrongUnit, extra };
}

// 拡張計測の設定のうち、kEnhancedMeasurement と違う項目の名前を返す。
// API の JSON は false の項目を省くので、無い項目は false として比べる。
export function compareEnhancedMeasurement(settings) {
  return Object.keys(kEnhancedMeasurement).filter((key) => (settings[key] ?? false) !== kEnhancedMeasurement[key]);
}
