import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat.js';
dayjs.extend(customParseFormat);

import * as fml from '../lib/fml.js';
import { MomentStatus, MomentTier } from '../lib/protocol.js';

type Moment = {
  timestamp: dayjs.Dayjs | undefined;
  subjectMonthDay: string | null;
  title: string;
  author: string;
  text: string;
  iconID: string | undefined;
  status: MomentStatus;
  // 以下、キュレーションの項目。
  tier: MomentTier;
  series: string[];
  // ねらい・解釈・振り返り（#80）。ura とエクスポートでだけ扱い、omote には出さない。null は未入力。
  intent: string | null;
};

type MomentSummary = {
  timestamp: dayjs.Dayjs | undefined;
  title: string;
  iconID: string | undefined;
  status: MomentStatus;
};

type GearMomentSummary = MomentSummary & Pick<Moment, 'subjectMonthDay'>;

// moment を引くときに、どこまで見せるか。
// omote（公開側）から引くときは必ず 'published'、ura（編集側）は 'all'。
// 呼び出し側に選ばせるため、Shelf/Repo の引数にデフォルト値は付けない。
type MomentVisibility = 'published' | 'all';

// 不正な値（欠けている場合も含む）は例外にする。draft や published に読み替えると、
// 古いクライアントからの保存で公開状態が黙って変わってしまうため。
export function parseMomentStatus(str: unknown): MomentStatus {
  if (str === 'draft' || str === 'published') {
    return str;
  }
  throw new Error(`Invalid moment status: ${str}`);
}

export function parseMomentTier(str: unknown): MomentTier {
  if (str === 'favorite' || str === 'normal' || str === 'rough') {
    return str;
  }
  throw new Error(`Invalid moment tier: ${str}`);
}

export function parseMomentSeries(v: unknown): string[] {
  if (Array.isArray(v) && v.every((s) => typeof s === 'string')) {
    return v;
  }
  throw new Error(`Invalid moment series: ${JSON.stringify(v)}`);
}

// null は未入力。欠けている（undefined）ときも例外にする（null に読み替えると、古いクライアントからの保存で値が消える）。
export function parseMomentIntent(v: unknown): string | null {
  if (v === null || typeof v === 'string') {
    return v;
  }
  throw new Error(`Invalid moment intent: ${JSON.stringify(v)}`);
}

// moment のアイコンにする entity。本文の最初の [image]、無ければ最初の [video]・[audio]。
// SAVE（Shelf.updateMoment）は書くたびにこれで求め直す。
export function momentIconID(doc: fml.Document): string | undefined {
  let iconID: string | undefined = undefined;
  for (const block of doc.leafBlocks()) {
    let found = false;
    switch (block.type) {
      case 'image':
        if (block.entity !== undefined) {
          iconID = block.entity;
          found = true;
        }
        break;
      case 'video':
      case 'audio':
        if (block.entity !== undefined && iconID === undefined) {
          iconID = block.entity;
        }
        break;
    }
    if (found) {
      break;
    }
  }
  return iconID;
}

const kSubjectMonthDayYear = 2000;
const kSubjectMonthDayEpoch = Date.UTC(kSubjectMonthDayYear, 0, 1);
const kSubjectMonthDayYearLength = Date.UTC(kSubjectMonthDayYear + 1, 0, 1) - kSubjectMonthDayEpoch;

export const kSubjectMonthDayError = '題材の月日は月/日（例 8/15）で入力してください。';

export function isSubjectMonthDay(value: unknown): value is string | null {
  return value === null || (
    typeof value === 'string' && dayjs(`${kSubjectMonthDayYear}-${value}`, 'YYYY-MM-DD', true).isValid()
  );
}

// 2月29日も含め、作品の日時の年に依存しない位置を返す。
export function subjectMonthDayYearFraction(value: string): number {
  const [month, day] = value.split('-').map(Number);
  return (Date.UTC(kSubjectMonthDayYear, month - 1, day) - kSubjectMonthDayEpoch) / kSubjectMonthDayYearLength;
}

const kMomentTimeFormat = 'YYYY/MM/DD HH:mm:ss';
const kMomentPathFormat = '/YYYY/MM/DD/HH:mm:ss/';

export function parseMomentPath(str: string): dayjs.Dayjs {
  return dayjs(str, kMomentPathFormat);
}

export function formatMomentPath(time: dayjs.Dayjs): string {
  return time.format(kMomentPathFormat);
}

export function parseMomentTime(str: string): dayjs.Dayjs {
  return dayjs(str, kMomentTimeFormat);
}

export function formatMomentTime(time: dayjs.Dayjs): string {
  return time.format(kMomentTimeFormat);
}

export {
  Moment,
  MomentTier,
  MomentSummary,
  GearMomentSummary,
  MomentVisibility,
};
