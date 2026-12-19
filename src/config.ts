// ビルド時の設定。
export const BASE_URL: string = import.meta.env.BASE_URL || '/';
/** 記入例入りテンプレのスプレッドシートURL（任意）。設定すると「テンプレをコピー」ボタンが出る */
export const TEMPLATE_SHEET_URL: string = import.meta.env.VITE_TEMPLATE_SHEET_URL || '';
/** アプリと一緒に配信するテンプレ（Excel形式） */
export const TEMPLATE_XLSX_PATH = 'template/awase-template.xlsx';

export function appUrl(hash: string): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#${hash}`;
}
