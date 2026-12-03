import { describe, it } from 'mocha';
import assert from 'assert';

import { isSubjectMonthDay, parseMomentStatus, subjectMonthDayYearFraction } from './Moment.js';

describe("parseMomentStatus", () => {
  it("draft と published はそのまま通す", () => {
    assert.strictEqual(parseMomentStatus('draft'), 'draft');
    assert.strictEqual(parseMomentStatus('published'), 'published');
  });
  // 欠けた値を draft/published に読み替えると、status を送らない古いクライアントからの
  // 保存で公開状態が黙って変わってしまう。
  it("それ以外は欠けた値も含めて例外にする", () => {
    for (const v of ['unlisted', '', 'Published', undefined, null, 1]) {
      assert.throws(() => parseMomentStatus(v), /Invalid moment status/, String(v));
    }
  });
});

describe("subjectMonthDay", () => {
  it("年の無い月日と null を受け付ける", () => {
    for (const value of [null, '01-01', '02-29', '12-31']) {
      assert.strictEqual(isSubjectMonthDay(value), true, String(value));
    }
    for (const value of [undefined, '', '2-29', '02-30', '04-31', '2025-08-15', '08-15\n', '13-01']) {
      assert.strictEqual(isSubjectMonthDay(value), false, String(value));
    }
  });

  it("2月29日は歯車の1年に含める", () => {
    assert.strictEqual(subjectMonthDayYearFraction('01-01'), 0);
    assert.strictEqual(subjectMonthDayYearFraction('02-29'), 59 / 366);
    assert.strictEqual(subjectMonthDayYearFraction('03-01'), 60 / 366);
    assert.strictEqual(subjectMonthDayYearFraction('12-31'), 365 / 366);
  });
});
