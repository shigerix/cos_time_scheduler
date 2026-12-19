import { useEffect, useMemo, useState } from 'react';
import { BASE_URL } from '../config.ts';
import { EventPoller, type FeedState } from '../data/poller.ts';
import { loadCache, purgeEvent, saveCache } from '../data/storage.ts';

/** 併せごとに独立した取得。併せが変わると古いリクエストは中断する。 */
export function useFeed(eventId: string, { useCache = true }: { useCache?: boolean } = {}) {
  const poller = useMemo(() => {
    const cached = useCache ? loadCache(eventId) : null;
    return new EventPoller(eventId, {
      baseUrl: BASE_URL,
      initial: cached && cached.file.status === 'live' ? cached : null,
    });
  }, [eventId, useCache]);
  const [state, setState] = useState<FeedState>(() => poller.getState());

  useEffect(() => {
    setState(poller.getState());
    const off = poller.subscribe((s) => {
      setState(s);
      if (s.file && !s.fromCache && s.lastFetchedAt) {
        if (s.file.status === 'closed') purgeEvent(eventId);
        else if (useCache) saveCache(eventId, { file: s.file, fetchedAt: s.lastFetchedAt });
      }
    });
    poller.start();
    return () => {
      off();
      poller.stop();
    };
  }, [poller, eventId, useCache]);

  return { state, refresh: () => void poller.refresh() };
}

/** 少なくとも1分ごと・画面復帰時に再計算するための現在時刻 */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 15_000);
    const vis = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  return now;
}
