import { useEffect, useState } from 'react';
import { isEventId } from './model/ids.ts';
import { ParticipantApp, SheetParticipantApp } from './ui/Participant.tsx';
import { SheetCheck } from './ui/SheetCheck.tsx';
import { isSheetId } from './sheet/url.ts';
import { AdminHome } from './ui/AdminHome.tsx';
import { AdminEditor } from './ui/AdminEditor.tsx';

export type Route =
  | { name: 'home' }
  | { name: 'admin' }
  | { name: 'admin-event'; eventId: string }
  | { name: 'participant'; eventId: string }
  | { name: 'sheet-participant'; sheetId: string }
  | { name: 'sheet-admin'; sheetId: string }
  | { name: 'bad'; reason: string };

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '').split('?')[0];
  const seg = path.split('/').filter(Boolean);
  if (seg.length === 0) return { name: 'home' };
  if (seg[0] === 'admin' && seg.length === 1) return { name: 'admin' };
  if (seg[0] === 'admin' && seg.length === 2)
    return isEventId(seg[1]) ? { name: 'admin-event', eventId: seg[1] } : { name: 'bad', reason: 'URLの併せIDが正しくありません' };
  if (seg[0] === 'p' && seg.length === 2)
    return isEventId(seg[1]) ? { name: 'participant', eventId: seg[1] } : { name: 'bad', reason: 'URLの併せIDが正しくありません' };
  if (seg[0] === 's' && seg.length === 2)
    return isSheetId(seg[1]) ? { name: 'sheet-participant', sheetId: seg[1] } : { name: 'bad', reason: 'URLのシートIDが正しくありません' };
  if (seg[0] === 'sheet' && seg.length === 2)
    return isSheetId(seg[1]) ? { name: 'sheet-admin', sheetId: seg[1] } : { name: 'bad', reason: 'URLのシートIDが正しくありません' };
  return { name: 'bad', reason: 'ページが見つかりません' };
}

/** 未保存の変更があるときに画面を離れる前に確認する */
let leaveGuard: (() => boolean) | null = null;
export function setLeaveGuard(fn: (() => boolean) | null) {
  leaveGuard = fn;
}

export function navigate(hash: string) {
  window.location.hash = hash;
}

export function App() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    let current = window.location.hash;
    const on = () => {
      const next = window.location.hash;
      if (leaveGuard && next !== current && !leaveGuard()) {
        // 戻る・移動を取り消す
        history.replaceState(null, '', current || '#/');
        return;
      }
      current = next;
      setHash(next);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const route = parseHash(hash);
  switch (route.name) {
    case 'participant':
      return <ParticipantApp key={route.eventId} eventId={route.eventId} />;
    case 'sheet-participant':
      return <SheetParticipantApp key={route.sheetId} sheetId={route.sheetId} />;
    case 'sheet-admin':
      return <SheetCheck key={route.sheetId} sheetId={route.sheetId} />;
    case 'admin':
      return <AdminHome />;
    case 'admin-event':
      return <AdminEditor key={route.eventId} eventId={route.eventId} />;
    case 'home':
      return (
        <main className="page narrow">
          <h1 className="title">併せのタイスケ</h1>
          <p>参加者の方は、主催者から届いた参加者用URLかQRコードを開いてください。</p>
          <p>
            <a className="btn" href="#/admin">
              管理者の方はこちら
            </a>
          </p>
        </main>
      );
    default:
      return (
        <main className="page narrow">
          <h1 className="title">併せのタイスケ</h1>
          <p role="alert">{route.reason}。URLをもう一度確認してください。</p>
        </main>
      );
  }
}
