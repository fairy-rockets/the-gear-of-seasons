import Asset from '../../../lib/Asset.js';

import { MomentStatus, MomentTier } from '../../../lib/protocol.js';

import UraTemplate from './UraTemplate.js';

type EditorData = {
  title: string;
  author: string;
  date: string;
  subjectMonthDay: string;
  text: string;
  status: MomentStatus;
  tier: MomentTier;
  // カンマ区切りで1つの文字列にしたもの。
  series: string;
  // 未入力（null）は空の文字列。
  intent: string;
};

class EditorTemplate {
  private readonly template: UraTemplate<EditorData>;
  constructor(template: UraTemplate) {
    this.template = template;
  }
  static async create(asset: Asset): Promise<EditorTemplate> {
    const template = await UraTemplate.create<EditorData>(asset, 'edit.hbs');
    return new EditorTemplate(template);
  }
  render(data: EditorData): string {
    return this.template.render(data);
  }
}

export default EditorTemplate;
export {
  EditorData,
};
