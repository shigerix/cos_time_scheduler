// ビルド時の設定。GitHub Actions では GITHUB_REPOSITORY から自動で入る（vite.config.ts 参照）。
export const BASE_URL: string = import.meta.env.BASE_URL || '/';
export const GITHUB_REPO: string = import.meta.env.VITE_GITHUB_REPO || '';
export const GITHUB_BRANCH: string = import.meta.env.VITE_GITHUB_BRANCH || 'main';
export const EVENTS_DIR = 'public/events';
/** 記入例入りテンプレのスプレッドシートURL（任意）。設定すると「テンプレをコピー」ボタンが出る */
export const TEMPLATE_SHEET_URL: string = import.meta.env.VITE_TEMPLATE_SHEET_URL || '';
/** アプリと一緒に配信するテンプレ（Excel形式） */
export const TEMPLATE_XLSX_PATH = 'template/awase-template.xlsx';

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** GitHub公式画面へのリンク（固定ホスト）。リポジトリ未設定なら null */
export function githubLinks(eventId: string) {
  if (!REPO_RE.test(GITHUB_REPO)) return null;
  const root = `https://github.com/${GITHUB_REPO}`;
  const b = encodeURIComponent(GITHUB_BRANCH);
  return {
    repo: root,
    newFile: `${root}/new/${b}/${EVENTS_DIR}?filename=${eventId}.json`,
    upload: `${root}/upload/${b}/${EVENTS_DIR}`,
    edit: `${root}/edit/${b}/${EVENTS_DIR}/${eventId}.json`,
    view: `${root}/blob/${b}/${EVENTS_DIR}/${eventId}.json`,
    pulls: `${root}/pulls`,
    actions: `${root}/actions`,
  };
}

export function appUrl(hash: string): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#${hash}`;
}
