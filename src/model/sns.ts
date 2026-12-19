import type { SnsService } from './types.ts';

const RULES: Record<SnsService, { re: RegExp; hosts: string[]; profile: (h: string) => string }> = {
  x: {
    re: /^[A-Za-z0-9_]{1,15}$/,
    hosts: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'mobile.x.com'],
    profile: (h) => `https://x.com/${h}`,
  },
  instagram: {
    re: /^[A-Za-z0-9._]{1,30}$/,
    hosts: ['instagram.com', 'www.instagram.com'],
    profile: (h) => `https://www.instagram.com/${h}/`,
  },
};

const RESERVED = new Set(['home', 'share', 'intent', 'i', 'p', 'reel', 'reels', 'explore', 'stories', 'search', 'hashtag', 'accounts']);

/** @付き・なしのID、または該当サービスのプロフィールURLから正規化したIDを取り出す。不正なら null */
export function normalizeHandle(service: SnsService, input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  let handle = text;
  if (/^https?:\/\//i.test(text) || text.includes('/')) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
      return null;
    }
    if (!RULES[service].hosts.includes(url.hostname.toLowerCase())) return null;
    const seg = url.pathname.split('/').filter(Boolean);
    if (seg.length === 0) return null;
    handle = seg[0];
    if (RESERVED.has(handle.toLowerCase())) return null;
  }
  handle = handle.replace(/^@/, '');
  return RULES[service].re.test(handle) ? handle : null;
}

/** 検証済みIDと固定HTTPSホストからリンクを作る。不正なIDなら null */
export function profileUrl(service: SnsService, handle: string): string | null {
  return RULES[service].re.test(handle) ? RULES[service].profile(handle) : null;
}
