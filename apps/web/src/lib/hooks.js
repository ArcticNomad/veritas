import { useEffect, useRef } from 'react';
export { useLoad, useNow } from '@veritas/ui';
import { getSocket } from './socket.js';

/** Subscribe to a socket event for the component's lifetime. */
export function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = getSocket();
    const fn = (...args) => ref.current(...args);
    s.on(event, fn);
    return () => s.off(event, fn);
  }, [event]);
}

/** Re-run when the socket (re)connects — used to rejoin rooms. */
export function useOnConnect(fn, deps = []) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const s = getSocket();
    const h = () => ref.current();
    s.on('connect', h);
    if (s.connected) h();
    return () => s.off('connect', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
