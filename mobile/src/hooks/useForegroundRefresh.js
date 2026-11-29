import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/**
 * Invokes callback whenever the application returns from background/inactive to active foreground.
 */
export function useForegroundRefresh(callback, enabled = true) {
  const appStateRef = useRef(AppState.currentState);
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const subscription = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;

      if ((prev === 'background' || prev === 'inactive') && nextState === 'active') {
        callbackRef.current?.();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [enabled]);
}
