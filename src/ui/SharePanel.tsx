import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { appUrl } from '../config.ts';

/** 参加者用と管理者用のURLを離して置き、用途を明記する。QRは端末内で作る */
export function SharePanel({ participantHash, adminHash, adminNote, extra }: { participantHash: string; adminHash: string; adminNote: string; extra?: ReactNode }) {
  const pUrl = appUrl(participantHash);
  const aUrl = appUrl(adminHash);
  const [qr, setQr] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(pUrl, { margin: 1, width: 240 }).then(
      (d) => alive && setQr(d),
      () => alive && setQr(''),
    );
    return () => {
      alive = false;
    };
  }, [pUrl]);
  const copy = (t: string, label: string) =>
    navigator.clipboard?.writeText(t).then(
      () => setMsg(`${label}をコピーしました`),
      () => setMsg('コピーできませんでした。長押しで選択してください'),
    );
  return (
    <section>
      <h2 className="section-title">共有</h2>
      <div className="panel share-participant">
        <h3 className="section-sub">参加者用（参加者・カメラマンに配る）</h3>
        <p className="hint">予定・名簿・会場を見るだけのURLです。登録やログインは不要です。</p>
        <p className="url">{pUrl}</p>
        <button type="button" className="btn" onClick={() => copy(pUrl, '参加者用URL')}>
          参加者用URLをコピー
        </button>
        {qr ? <img src={qr} alt="参加者用URLのQRコード" width={240} height={240} /> : null}
      </div>
      <div className="panel share-admin">
        <h3 className="section-sub">管理者用（共同管理者だけに渡す）</h3>
        <p className="hint">{adminNote}</p>
        <p className="url">{aUrl}</p>
        <button type="button" className="btn" onClick={() => copy(aUrl, '管理者用URL')}>
          管理者用URLをコピー
        </button>
        {extra}
      </div>
      {msg ? <p className="ok">{msg}</p> : null}
    </section>
  );
}
