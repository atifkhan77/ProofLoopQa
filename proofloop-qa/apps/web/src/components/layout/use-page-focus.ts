import { useEffect, useRef, type RefObject } from 'react';

/**
 * After a client-side navigation: scrolls the content to the top and moves the focus to it, as a
 * full page load would. Without this, keyboard and screen reader users stay on the clicked link.
 */
export function usePageFocus(pathname: string): RefObject<HTMLElement | null> {
  const mainRef = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    const main = mainRef.current;
    if (!main) return;
    main.scrollTop = 0;
    // A page may already have focused one of its own fields.
    if (!main.contains(document.activeElement)) main.focus({ preventScroll: true });
  }, [pathname]);

  return mainRef;
}
