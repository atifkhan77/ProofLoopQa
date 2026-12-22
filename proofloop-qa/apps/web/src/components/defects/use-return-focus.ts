import { useRef } from 'react';

/**
 * Radix returns focus to its own Dialog.Trigger only. These dialogs are opened by page state, so
 * keyboard users would land on <body> after closing. Spread the result on Dialog.Content.
 */
export function useReturnFocus() {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    },
  };
}
