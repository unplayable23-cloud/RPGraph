import { useEffect, useRef } from 'react';

/** Escape closes the dialog only while its backdrop is the topmost one, so stacked dialogs close one at a time. */
export function useEscapeDismiss<T extends HTMLElement>(onDismiss: () => void) {
  const dialogRef = useRef<T | null>(null);
  const dismissRef = useRef(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; });
  useEffect(() => {
    function dismissOnEscape(event: KeyboardEvent) {
      const backdrop = dialogRef.current?.closest('.dialog-backdrop');
      if (event.key !== 'Escape' || event.defaultPrevented || !backdrop) return;
      const backdrops = document.querySelectorAll('.dialog-backdrop');
      if (backdrops[backdrops.length - 1] !== backdrop) return;
      event.preventDefault();
      dismissRef.current();
    }
    window.addEventListener('keydown', dismissOnEscape);
    return () => window.removeEventListener('keydown', dismissOnEscape);
  }, []);
  return dialogRef;
}
