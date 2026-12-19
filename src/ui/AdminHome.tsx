import { useState } from 'react';
import { navigate } from '../App.tsx';
import { isEventId, newEventId } from '../model/ids.ts';
import { fmtDateJa, isValidDate, parseHm } from '../model/time.ts';
import { loadRecent, removeRecent } from '../data/storage.ts';
import { setPendingNew } from './pending.ts';

export function AdminHome() {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('17:00');
  const [errors, setErrors] = useState<string[]>([]);
  const [reentry, setReentry] = useState('');
  const [reErr, setReErr] = useState('');
  const [recent, setRecent] = useState(loadRecent);

  const create = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const errs: string[] = [];
    const s = parseHm(start);
    const en = parseHm(end);
    if (!name.trim()) errs.push('併せの名前を入力してください');
    if (!isValidDate(date)) errs.push('開催日を入力してください');
    if (s === null || en === null) errs.push('開始・終了時刻を入力してください');
    else if (en <= s) errs.push('終了は開始より後にしてください（日付をまたぐ併せは作れません）');
    setErrors(errs);
    if (errs.length) return;
    const id = newEventId();
    setPendingNew(id, { name: name.trim(), date, startMin: s!, endMin: en!, studios: [], booths: [], people: [], slots: [] });
    navigate(`/admin/${id}`);
  };

  const reenter = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(reentry.trim().toLowerCase());
    if (!m || !isEventId(m[1])) {
      setReErr('併せIDか、管理用・参加者用のURLを貼り付けてください');
      return;
    }
    navigate(`/admin/${m[1]}`);
  };

  return (
    <main className="page narrow admin">
      <h1 className="title">併せのタイスケ　管理</h1>
      <p className="hint">
        この画面は誰でも開けます。ここでの編集は、この端末の作業内容にだけ反映されます。正式なデータの更新は、GitHubの公式画面で本人のアカウントから行います。
      </p>
      <section className="panel">
        <h2 className="section-title">併せを作成</h2>
        <form onSubmit={create} noValidate>
          <label>
            名前
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：星灯り併せ" />
          </label>
          <label>
            開催日
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <div className="row2">
            <label>
              開始
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label>
              終了
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          {errors.length ? (
            <ul className="errors" role="alert">
              {errors.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : null}
          <button className="btn primary" type="submit">
            作成して編集を始める
          </button>
        </form>
      </section>
      <section className="panel">
        <h2 className="section-title">IDから再入場</h2>
        <form onSubmit={reenter}>
          <label>
            併せIDまたはURL
            <input value={reentry} onChange={(e) => setReentry(e.target.value)} />
          </label>
          {reErr ? <p className="errors">{reErr}</p> : null}
          <button className="btn" type="submit">
            開く
          </button>
        </form>
      </section>
      <section className="panel">
        <h2 className="section-title">この端末の最近の併せ</h2>
        {recent.length === 0 ? <p className="empty">まだありません</p> : null}
        <ul className="pick-list">
          {recent.map((r) => (
            <li key={r.eventId} className="recent">
              <a className="pick" href={`#/admin/${r.eventId}`}>
                <span className="person-name">{r.name}</span>
                <span className="chars">{fmtDateJa(r.date)}</span>
              </a>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  removeRecent(r.eventId);
                  setRecent(loadRecent());
                }}
              >
                一覧から外す
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
