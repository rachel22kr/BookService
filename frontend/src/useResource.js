import { useEffect, useState } from 'react';

// Each screen cancels obsolete reads so old responses cannot overwrite current state.
export function useResource(load, dependencies) {
  const [state, setState] = useState({ loading: true, data: [], error: '' });
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, data: [], error: '' });
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ loading: false, data, error: '' });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ loading: false, data: [], error: error.message });
    });
    return () => controller.abort();
  }, dependencies);
  return state;
}
