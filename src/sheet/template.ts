// テンプレの決まり。テンプレを変えるときは TEMPLATE_VERSION を上げ、古い版の読み方も残すこと。

export const TEMPLATE_VERSION = 1;
export const SUPPORTED_VERSIONS = [1];

export const TABS = {
  basic: '基本',
  venue: '会場',
  people: '参加者',
  slots: '予定',
} as const;

export type TabKey = keyof typeof TABS;

/** 各タブの見出し（1行目）。required が欠けたら読み込めない */
export const COLUMNS: Record<TabKey, { required: string[]; optional: string[] }> = {
  basic: { required: ['項目', '内容'], optional: [] },
  venue: { required: ['スタジオ', 'ブース'], optional: ['フロア', '集合案内'] },
  people: { required: ['活動名', '役割'], optional: ['ID', 'キャラ', '衣装', 'X', 'Instagram', 'SNS公開の同意'] },
  slots: {
    required: ['開始', '終了', '種別', 'タイトル'],
    optional: ['ID', 'スタジオ', 'ブース', '場所メモ', '出演', 'カメラマン', 'スタッフ', '全員', '連絡', '中止理由'],
  },
};

/** 「基本」タブの項目名 */
export const BASIC_KEYS = {
  version: 'テンプレ版',
  name: '併せ名',
  date: '開催日',
  start: '開始',
  end: '終了',
  notice: '全体連絡',
  status: '公開状態',
} as const;
