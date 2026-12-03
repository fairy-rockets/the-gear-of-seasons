import path from 'path';
import { fileURLToPath } from 'url';
import * as os from 'os';
import * as fs from 'fs/promises';
import dayjs from 'dayjs';

import * as protocol from '../lib/protocol.js';
import * as fml from '../lib/fml.js';
import { probe } from '../lib/media/Probe.js';
import { resizeImage, makeImageIcon, makeVideoIcon, makeAudioIcon } from '../lib/media/Convert.js';

import Repo from '../repo/Repo.js';
import Storage from '../storage/Storage.js';
import { Entity, ImageEntity, VideoEntity, AudioEntity, ExternalEntity, ExternalVideoRef, ExternalVideoEntity, InternalEntity } from './Entity.js';
import {
  ExternalVideoError,
  ExternalVideoPlatform,
  defaultExternalVideoPlatforms,
  externalVideoEntityID,
} from './ExternalVideo.js';
import { EntityAnnotation, validateEntityAnnotation } from './EntityAnnotation.js';
import {
  Moment,
  MomentSummary,
  GearMomentSummary,
  MomentVisibility,
  formatMomentTime,
  momentIconID,
  parseMomentIntent,
  parseMomentSeries,
  parseMomentStatus,
  parseMomentTier,
  parseMomentTime,
} from './Moment.js';
import { momentListItem, momentMedia } from './MomentList.js';

const dirname = path.dirname(fileURLToPath(import.meta.url))

class Shelf {
  readonly storagePath: string;
  private readonly repo: Repo;
  private readonly storage: {
    original: Storage,
    medium: Storage,
    icon: Storage,
  };
  private readonly externalVideoPlatforms: ExternalVideoPlatform[];

  // externalVideoPlatforms はテスト用（YouTube に問い合わせない）。ふだんは環境変数の設定から作る。
  constructor(repo: Repo, externalVideoPlatforms?: ExternalVideoPlatform[]) {
    this.storagePath = path.join(dirname, '..', '..', '..', '_storage');
    this.repo = repo;
    this.storage = {
      original: new Storage(this.storagePath, 'original'),
      medium: new Storage(this.storagePath, 'medium'),
      icon: new Storage(this.storagePath, 'icon'),
    };
    this.externalVideoPlatforms = externalVideoPlatforms ?? defaultExternalVideoPlatforms();
  }

  /* ***********************************************************************************************
   * Entity
   ********************************************************************************************** */

  enumurateAllEntities(): AsyncGenerator<Entity> {
    return this.repo.enumurateAllEntities();
  }

  async findEntity(id: string): Promise<Entity | null> {
    return await this.repo.findEntity(id);
  }

  async resolveEntityPath(entity: Entity, type: 'original' | 'medium' | 'icon'): Promise<[string, string] | null> {
    switch(type) {
      case 'original':
        switch (entity.location) {
          case 'internal':
            return this.storage.original.fetch(entity.id);
          case 'external':
            // 外部の動画は、元ファイルを持たない。
            return null;
        }
      case 'medium':
        if (entity.type === 'image') {
          return this.storage.medium.fetch(entity.mediumID);
        } else {
          return null;
        }
      case 'icon':
        return this.storage.icon.fetch(entity.iconID);
    }
  }

  async insertEntity(data: Buffer): Promise<Entity> {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'the-gear-of-seasons-upload-'));
    try {
      const tempPath = path.join(tempDir, 'temp');
      await fs.writeFile(tempPath, data);
      const meta = await probe(tempPath);
      const originalPath = path.join(tempDir, `original.${meta.ext}`);
      await fs.rename(tempPath, originalPath);
      const mediumPath = path.join(tempDir, 'medium.jpg');
      const iconPath = path.join(tempDir, 'icon.jpg');
      const originalID = await this.storage.original.upload(originalPath);
      let entity: Entity;
      switch (meta.type) {
        case 'image': {
          await resizeImage(originalPath, mediumPath, 2048);
          const mediumID = await this.storage.medium.upload(mediumPath);
          await makeImageIcon(originalPath, iconPath, 256);
          const iconID = await this.storage.icon.upload(iconPath);
          entity = {
            type: 'image',
            location: 'internal',
            id: originalID,
            mediumID: mediumID,
            iconID: iconID,
            mimeType: meta.mimeType,
            timestamp: meta.timestamp,
            width: meta.width,
            height: meta.height,
          } as ImageEntity;
          break;
        }
        case 'video': {
          await makeVideoIcon(originalPath, iconPath, meta.duration!! / 2.0, 256);
          const iconID = await this.storage.icon.upload(iconPath);
          entity = {
            type: 'video',
            location: 'internal',
            id: originalID,
            iconID: iconID,
            mimeType: meta.mimeType,
            timestamp: meta.timestamp,
            width: meta.width,
            height: meta.height,
            duration: meta.duration,
          } as VideoEntity;
          break;
        }
        case 'audio': {
          await makeAudioIcon(originalPath, iconPath, meta.duration!! * 3.0 / 4.0, 256);
          const iconID = await this.storage.icon.upload(iconPath);
          entity = {
            type: 'audio',
            location: 'internal',
            id: originalID,
            iconID: iconID,
            mimeType: meta.mimeType,
            timestamp: meta.timestamp,
            duration: meta.duration,
          } as AudioEntity;
          break;
        }
        default:
          throw new Error('[FIXME] Unreachable code!');
      }
      await this.repo.insertEntity(entity);
      return entity;
    } finally {
      await fs.rm(tempDir, {
        recursive: true,
        force: true,
      });
    }
  }

  // 外部（今は YouTube だけ）の動画の URL から entity を作る。同じ動画の entity が既にあれば、外部に問い合わせずにそれを返す。
  // 取り込めない URL・動画なら例外を投げる。
  async insertExternalVideo(url: string): Promise<Entity> {
    let video: ExternalVideoRef | null = null;
    let platform: ExternalVideoPlatform | null = null;
    for (const p of this.externalVideoPlatforms) {
      video = p.match(url);
      if (video !== null) {
        platform = p;
        break;
      }
    }
    if (video === null || platform === null) {
      throw new ExternalVideoError(400, `埋め込めない URL です（今は YouTube の動画だけ）: ${url}`);
    }
    const id = externalVideoEntityID(video);
    const found = await this.findEntity(id);
    if (found !== null) {
      return found;
    }
    const { info, thumbnail } = await platform.fetch(video);
    const entity: ExternalVideoEntity = {
      type: 'video',
      location: 'external',
      id: id,
      iconID: await this.generateExternalVideoIcon(thumbnail),
      timestamp: info.timestamp,
      width: info.width,
      height: info.height,
      duration: info.duration,
      externalRef: video,
    };
    await this.repo.insertEntity(entity);
    return entity;
  }

  // 外部の動画のサムネイルから icon を作り、storage に置く。
  private async generateExternalVideoIcon(thumbnail: Buffer): Promise<string> {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'the-gear-of-seasons-upload-'));
    try {
      const thumbnailPath = path.join(tempDir, 'thumbnail');
      const iconPath = path.join(tempDir, 'icon.jpg');
      await fs.writeFile(thumbnailPath, thumbnail);
      try {
        await makeImageIcon(thumbnailPath, iconPath, 256);
      } catch (e) {
        // 取れたサムネイルが画像として読めない（エラーのページが返った、など）のは、外部の応答の問題なので 502 にする。
        throw new ExternalVideoError(502, `外部の動画のサムネイルを icon にできません: ${(e as Error).message}`);
      }
      return await this.storage.icon.upload(iconPath);
    } finally {
      await fs.rm(tempDir, {
        recursive: true,
        force: true,
      });
    }
  }

  // 外部の動画の entity を、外部から取り直した icon・大きさ・長さで書き換える。id と timestamp は変えない。
  private async regenerateExternalVideoCache(entity: ExternalVideoEntity) {
    const platform = this.externalVideoPlatforms.find((p) => p.platform === entity.externalRef.platform);
    if (platform === undefined) {
      throw new Error(`[FIXME] Unknown external video platform: ${entity.externalRef.platform}`);
    }
    const { info, thumbnail } = await platform.fetch(entity.externalRef);
    const newEntity: ExternalVideoEntity = {
      ...entity,
      iconID: await this.generateExternalVideoIcon(thumbnail),
      width: info.width,
      height: info.height,
      duration: info.duration,
    };
    await this.repo.updateEntity(newEntity);
  }

  async deleteEntity(e: Entity) {
    switch (e.location) {
      case 'internal':
        await this.deleteInternalEntity(e);
        break;
      case 'external':
        await this.deleteExternalEntity(e);
        break;
    }
  }

  private async deleteInternalEntity(e: InternalEntity) {
    switch(e.type) {
      case 'image':
        await this.storage.original.remove(e.id);
        await this.storage.medium.remove(e.mediumID);
        await this.storage.icon.remove(e.iconID);
        await this.repo.deleteEntity(e);
        break;
      case 'audio':
        await this.storage.original.remove(e.id);
        await this.storage.icon.remove(e.iconID);
        await this.repo.deleteEntity(e);
        break;
      case 'video':
        await this.storage.original.remove(e.id);
        await this.storage.icon.remove(e.iconID);
        await this.repo.deleteEntity(e);
        break;
    }
  }

  // 外部の entity は、元ファイルを持たず icon だけを storage に持つ。
  private async deleteExternalEntity(e: ExternalEntity) {
    await this.storage.icon.remove(e.iconID);
    await this.repo.deleteEntity(e);
  }

  async regenerateEntityCache(entity: Entity) {
    switch (entity.location) {
      case 'internal':
        return await this.regenerateInternalEntityCache(entity);
      case 'external':
        await this.regenerateExternalVideoCache(entity);
        return entity;
    }
  }

  // 元ファイルから medium・icon と大きさ・長さを作り直す。
  private async regenerateInternalEntityCache(entity: InternalEntity) {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'the-gear-of-seasons-upload-'));
    try {
      const mediumPath =
        entity.mimeType === 'image/gif' ? path.join(tempDir, 'medium.gif') :
                                          path.join(tempDir, 'medium.jpg');
      const iconPath = path.join(tempDir, 'icon.jpg');
      const [originalPath, probeResult] = await (async () => {
        // regenerate-cache が失敗の理由として出すので、元ファイルが無いことが分かるエラーにする。
        const found = await this.storage.original.fetch(entity.id);
        if (found === null) {
          throw new Error('original not found in storage');
        }
        const [base, filename] = found;
        const probeResult = await probe(path.join(base, filename));
        const originalPath = path.join(tempDir, `original.${probeResult.ext}`);
        await fs.copyFile(path.join(base, filename), originalPath);
        return [originalPath, probeResult];
      })();
      let newEntity: Entity;
      switch (entity.type) {
        case 'image': {
          await resizeImage(originalPath, mediumPath, 2048);
          const mediumID = await this.storage.medium.upload(mediumPath);
          await makeImageIcon(originalPath, iconPath, 256);
          const iconID = await this.storage.icon.upload(iconPath);
          newEntity = {
            type: 'image',
            location: 'internal',
            id: entity.id,
            mediumID: mediumID,
            iconID: iconID,
            mimeType: entity.mimeType,
            timestamp: entity.timestamp,
            width: probeResult.width!!,
            height: probeResult.height!!,
          } as ImageEntity;
          break;
        }
        case 'video': {
          await makeVideoIcon(originalPath, iconPath, entity.duration!! / 2.0, 256);
          const iconID = await this.storage.icon.upload(iconPath);
          newEntity = {
            type: 'video',
            location: 'internal',
            id: entity.id,
            iconID: iconID,
            mimeType: entity.mimeType,
            timestamp: entity.timestamp,
            width: probeResult.width,
            height: probeResult.height,
            duration: probeResult.duration,
          } as VideoEntity;
          break;
        }
        case 'audio': {
          await makeAudioIcon(originalPath, iconPath, entity.duration!! * 3.0 / 4.0, 256);
          const iconID = await this.storage.icon.upload(iconPath);
          newEntity = {
            type: 'audio',
            location: 'internal',
            id: entity.id,
            iconID: iconID,
            mimeType: entity.mimeType,
            timestamp: entity.timestamp,
            duration: probeResult.duration,
          } as AudioEntity;
          break;
        }
        default:
          throw new Error('[FIXME] Unreachable code!');
      }
      await this.repo.updateEntity(newEntity);
      return entity;
    } finally {
      await fs.rm(tempDir, {
        recursive: true,
        force: true,
      });
    }
  }

  async resolveFilepaths(entity: Entity): Promise<Set<string>> {
    const set = new Set<string>();
    switch (entity.location) {
      case 'internal': {
        const originalPath = this.storage.original.resolveAbsolutePath(entity.id);
        if (originalPath !== null) {
          set.add(originalPath);
        }
        break;
      }
      case 'external':
        // 外部の entity は、元ファイルを持たない。
        break;
    }
    const iconPath = this.storage.icon.resolveAbsolutePath(entity.iconID);
    if (iconPath !== null) {
      set.add(iconPath);
    }
    switch (entity.type) {
      case 'audio':
        break;
      case 'video':
        break;
      case 'image': {
        const mediumPath = this.storage.medium.resolveAbsolutePath(entity.mediumID);
        if (mediumPath !== null) {
          set.add(mediumPath);
        }
      }
        break;
    }
    return set;
  }

  // ura の SAVE。import-curation もこれで書く。Save.Request のすべての項目を書く。
  async updateMoment(req: protocol.Moment.Save.Request): Promise<Moment> {
    const m = await this.makeMomentFromRequest(req);
    if (req.originalDate === null) {
      // new
      await this.repo.insertMoment(m);
    } else {
      // update
      const oldTimestamp = parseMomentTime(req.originalDate);
      if (!oldTimestamp.isValid()) {
        throw new Error(`Invalid old date: ${req.originalDate}`);
      }
      if (!await this.repo.updateMoment(oldTimestamp, m)) {
        throw new Error(`Moment not found: ${req.originalDate}`);
      }
    }
    return m;
  }

  /* ***********************************************************************************************
   * Moment
   ********************************************************************************************** */

  private async makeMomentFromRequest(req: protocol.Moment.Save.Request): Promise<Moment> {
    const status = parseMomentStatus(req.status);
    const tier = parseMomentTier(req.tier);
    const series = parseMomentSeries(req.series);
    const intent = parseMomentIntent(req.intent);
    let date = req.date;
    const doc = fml.parse(req.text);
    if (date === null || date.length === 0) {
      for (const block of doc.leafBlocks()) {
        if ((block.type === 'image' || block.type === 'video') && block.entity !== undefined) {
          const e = await this.findEntity(block.entity);
          if (e === null || e.timestamp === undefined) {
            continue;
          }
          date = formatMomentTime(e.timestamp);
          break;
        }
      }
      if (date === null || date.length === 0) {
        date = formatMomentTime(dayjs());
      }
    }
    const timestamp = parseMomentTime(date);
    if (!timestamp.isValid()) {
      throw new Error(`Invalid timestamp: ${date}`);
    }
    return {
      timestamp: timestamp,
      subjectMonthDay: req.subjectMonthDay,
      title: req.title,
      author: req.author,
      text: req.text,
      iconID: momentIconID(doc),
      status: status,
      tier: tier,
      series: series,
      intent: intent,
    };
  }

  // 下書きも含めた全件。gc などが使用中の entity を数えるのに使うので、絞らない。
  enumurateAllMoments(): AsyncGenerator<Moment> {
    return this.repo.enumurateAllMoments();
  }

  // 以下、visibility は omote から呼ぶなら 'published'、ura から呼ぶなら 'all'。
  // ura の一覧（/moments/）の要約。新しい順。注釈は1度にまとめて引く。
  async findMomentListItems(visibility: MomentVisibility): Promise<protocol.Moment.List.Item[]> {
    const moments = await this.repo.findAllMoments(visibility);
    const docs = moments.map((m) => fml.parse(m.text));
    const ids = [...new Set(docs.flatMap((doc) => momentMedia(doc).map((it) => it.entity)))];
    const annotations = await this.repo.findEntityAnnotations(ids);
    return moments.map((m, i) => momentListItem(m, docs[i], annotations));
  }

  async findMoment(timestamp: dayjs.Dayjs, visibility: MomentVisibility, forUpdate = false): Promise<Moment | null> {
    return await this.repo.findMoment(timestamp, visibility, forUpdate);
  }

  async findMomentSummariesWithIcons(visibility: MomentVisibility): Promise<GearMomentSummary[]> {
    return await this.repo.findMomentSummariesWithIcons(visibility);
  }

  async findAllMomentSummaries(visibility: MomentVisibility): Promise<MomentSummary[]> {
    return await this.repo.findAllMomentSummaries(visibility);
  }

  async findPreviousMomentSummary(timestamp: dayjs.Dayjs, visibility: MomentVisibility): Promise<MomentSummary | null> {
    return await this.repo.findPreviousMomentSummary(timestamp, visibility);
  }

  async findNextMomentSummary(timestamp: dayjs.Dayjs, visibility: MomentVisibility): Promise<MomentSummary | null> {
    return await this.repo.findNextMomentSummary(timestamp, visibility);
  }

  async deleteMoment(timestamp: dayjs.Dayjs): Promise<boolean> {
    return await this.repo.deleteMoment(timestamp);
  }

  /* ***********************************************************************************************
   * Curation
   ********************************************************************************************** */

  async findEntityAnnotation(entityID: string): Promise<EntityAnnotation | null> {
    return await this.repo.findEntityAnnotation(entityID);
  }

  // 注釈の行が無い entity は、返す Map に入らない。
  async findEntityAnnotations(entityIDs: string[]): Promise<Map<string, EntityAnnotation>> {
    return await this.repo.findEntityAnnotations(entityIDs);
  }

  async saveEntityAnnotation(annotation: EntityAnnotation) {
    const entity = await this.repo.findEntity(annotation.entityID);
    if (entity === null) {
      throw new Error(`Entity not found: ${annotation.entityID}`);
    }
    validateEntityAnnotation(entity, annotation);
    await this.repo.upsertEntityAnnotation(annotation);
  }
}

export default Shelf;
