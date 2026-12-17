import { useEffect, useState } from 'react';
import { checkApplication, type FetchFn } from './api';
import { HEARTBEAT_EVERY_MS, NO_HEARTBEAT, afterCheck, viewOf, type HeartbeatView } from './heartbeat';

export function useHeartbeat(enabled: boolean, source: () => FetchFn): HeartbeatView | null {
  const [state, setState] = useState(NO_HEARTBEAT);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    if (!enabled) return undefined;
    let left = false;
    async function check(): Promise<void> {
      if (!navigator.onLine) return;
      const good = await checkApplication(source());
      if (!left) setState((before) => afterCheck(before, good, new Date()));
    }
    function follow(): void {
      setOnline(navigator.onLine);
      void check();
    }
    void check();
    const timer = setInterval(() => void check(), HEARTBEAT_EVERY_MS);
    window.addEventListener('online', follow);
    window.addEventListener('offline', follow);
    return () => {
      left = true;
      clearInterval(timer);
      window.removeEventListener('online', follow);
      window.removeEventListener('offline', follow);
    };
  }, [enabled, source]);
  return enabled ? viewOf(state, online) : null;
}
