import {FastifyReply, FastifyRequest, RequestGenericInterface} from 'fastify';
import dayjs from 'dayjs';

import * as protocol from '../../lib/protocol.js';

import Shelf from '../../shelf/Shelf.js';
import {formatMomentPath, formatMomentTime, subjectMonthDayYearFraction} from '../../shelf/Moment.js';

const kFullTurn = Math.PI * 2;
const kSectorCount = 24;
const kMaxPerSector = 6;
const kMaxSize = kSectorCount * kMaxPerSector;
const kHalfSector = kFullTurn / kSectorCount / 2;

export interface RandomSelectionControllerInterface extends RequestGenericInterface {
  Querystring: {
    size?: string,
  }
}

export default class RandomSelectionController {
  private readonly shelf: Shelf;
  private constructor(shelf: Shelf) {
    this.shelf = shelf;
  }
  static async create(shelf: Shelf): Promise<RandomSelectionController> {
    return new RandomSelectionController(shelf);
  }
  async handle(_req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
    const req = _req as FastifyRequest<RandomSelectionControllerInterface>;
    const requestedSize = req.query.size;
    if (requestedSize !== undefined && (typeof requestedSize !== 'string' || !/^\d+$/.test(requestedSize))) {
      return reply.code(400).send({ error: 'size must be a non-negative integer' });
    }
    const size = requestedSize === undefined ? kMaxSize : Math.min(Number(requestedSize), kMaxSize);
    const moments = size === 0 ? [] : await this.shelf.findMomentSummariesWithIcons('published');
    const candidates = [];
    const yearBounds = new Map<number, {start: dayjs.Dayjs, length: number}>();
    for (const {timestamp, iconID, title, subjectMonthDay} of moments) {
      if (iconID === undefined || timestamp === undefined || !timestamp.isValid()) {
        continue;
      }
      if (subjectMonthDay !== null) {
        const angle = subjectMonthDayYearFraction(subjectMonthDay) * kFullTurn;
        candidates.push({angle, timestamp, iconID, title, subjectMonthDay});
        continue;
      }
      const year = timestamp.year();
      let bounds = yearBounds.get(year);
      if (bounds === undefined) {
        const start = timestamp.startOf('year');
        bounds = {start, length: timestamp.endOf('year').diff(start)};
        yearBounds.set(year, bounds);
      }
      const angle = (timestamp.diff(bounds.start) / bounds.length) * kFullTurn;
      candidates.push({angle, timestamp, iconID, title, subjectMonthDay});
    }
    const results: protocol.Moment.Search.Response[] = selectSeasonalMoments(candidates, size).map(
      ({angle, timestamp, iconID, title, subjectMonthDay}) => {
        const path = formatMomentPath(timestamp);
        return {
          angle,
          date: formatMomentTime(timestamp),
          ...(subjectMonthDay === null ? {} : {subjectMonthDay}),
          title,
          path,
          imageURL: `/entity/${iconID}/icon`,
          bodyURL: `/moment${path}`,
        };
      },
    );
    return reply
      .code(200)
      .type('application/json')
      .send(results);
  }
}

// 各巡で区画を一度ずつ回り、その巡で先に選んだ作品から離れた候補を優先する。
export function selectSeasonalMoments<T extends {angle: number}>(
  candidates: readonly T[], size: number, random = Math.random,
): T[] {
  const sectors = Array.from({length: kSectorCount}, () => [] as T[]);
  for (const candidate of candidates) {
    const sector = Math.floor((candidate.angle % kFullTurn) / kFullTurn * kSectorCount);
    sectors[sector].push(candidate);
  }
  // size で巡の途中までとなる場合も、優先される区画が固定されないようにする。
  for (let i = sectors.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [sectors[i], sectors[j]] = [sectors[j], sectors[i]];
  }
  const selected: T[] = [];
  for (let round = 0; round < kMaxPerSector && selected.length < size; round++) {
    const inRound: T[] = [];
    for (const sector of sectors) {
      if (selected.length === size) {
        break;
      }
      if (sector.length === 0) {
        continue;
      }
      const spaced = sector.filter((candidate) => inRound.every((other) => {
        const gap = Math.abs(candidate.angle - other.angle);
        return Math.min(gap, kFullTurn - gap) >= kHalfSector;
      }));
      const choices = spaced.length > 0 ? spaced : sector;
      const candidate = choices[Math.floor(random() * choices.length)];
      sector.splice(sector.indexOf(candidate), 1);
      inRound.push(candidate);
      selected.push(candidate);
    }
  }
  return selected;
}
