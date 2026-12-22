import { useEffect } from 'react';

const CLOSED = '.report-page details[data-definition]:not([open])';

/** A closed <details> is not printed. The definitions belong to the printed numbers, so they open for the print. */
export function usePrintDefinitions() {
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const open = () => {
      opened = [...document.querySelectorAll<HTMLDetailsElement>(CLOSED)];
      for (const element of opened) element.open = true;
    };
    const restore = () => {
      for (const element of opened) element.open = false;
      opened = [];
    };
    window.addEventListener('beforeprint', open);
    window.addEventListener('afterprint', restore);
    return () => {
      window.removeEventListener('beforeprint', open);
      window.removeEventListener('afterprint', restore);
    };
  }, []);
}
