import { useCallback, useEffect, useState } from 'react';

// Each screen cancels obsolete reads so old responses cannot overwrite current state.
export function useResource(load, dependencies) {
  const [state, setState] = useState({ loading: true, data: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, data: [], error: '' });
    Promise.resolve().then(() => load(controller.signal)).then(data => {
      if (!controller.signal.aborted) setState({ loading: false, data, error: '' });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ loading: false, data: [], error: error?.message || '데이터를 불러오지 못했어요.' });
    });
    return () => controller.abort();
  }, [...dependencies, attempt]);
  return { ...state, retry };
}
