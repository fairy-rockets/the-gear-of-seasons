import {describe, it} from 'mocha';
import assert from 'assert';

import {selectSeasonalMoments} from './RandomSelectionController.js';

const kKeepSectorOrder = () => 0.9999;

function candidate(degrees: number) {
  return {angle: degrees * Math.PI / 180};
}

describe('selectSeasonalMoments', () => {
  it('各区画を一度ずつ選んでから次の巡へ進み、区画あたり6件で止まる', () => {
    const candidates = Array.from({length: 24}, (_, sector) =>
      Array.from({length: 7}, (_, offset) => candidate(sector * 15 + offset + 1)),
    ).flat();
    for (const size of [25, 72, 96, 120, 144, 300]) {
      const result = selectSeasonalMoments(candidates, size, kKeepSectorOrder);
      assert.strictEqual(result.length, Math.min(size, 144));
      assert.strictEqual(new Set(result).size, result.length);
      for (let start = 0; start < result.length; start += 24) {
        const round = result.slice(start, start + 24);
        assert.strictEqual(new Set(round.map(({angle}) => Math.floor(angle * 12 / Math.PI))).size, round.length);
      }
    }
  });

  it('候補がない区画の枠は他の区画に回さない', () => {
    const clustered = [1, 2, 3, 4, 5, 6, 7].map(candidate);
    const lone = candidate(85);
    const result = selectSeasonalMoments([...clustered, lone], 144, kKeepSectorOrder);
    assert.strictEqual(result.length, 7);
    assert.ok(result.slice(0, 2).includes(lone));
    assert.strictEqual(new Set(result).size, result.length);
    assert.deepStrictEqual(selectSeasonalMoments([], 144), []);
    assert.deepStrictEqual(selectSeasonalMoments(clustered, 0), []);
  });

  it('年末年始にまたがる場合も離れた候補を優先し、近い候補しかなければ選ぶ', () => {
    const january = candidate(0.5);
    const december = candidate(352);
    const adjacent = candidate(359);
    assert.deepStrictEqual(
      selectSeasonalMoments([january, december, adjacent], 3, kKeepSectorOrder),
      [january, december, adjacent],
    );
    assert.deepStrictEqual(selectSeasonalMoments([january, adjacent], 2, kKeepSectorOrder), [january, adjacent]);
  });
});
