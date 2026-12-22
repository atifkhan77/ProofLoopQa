import { Suspense, type MouseEvent } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Sun, Moon, Monitor, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ErrorBoundary from '@/components/layout/ErrorBoundary';
import MobileNav from '@/components/layout/MobileNav';
import PageLoader from '@/components/layout/PageLoader';
import SidebarNav from '@/components/layout/SidebarNav';
import { usePageFocus } from '@/components/layout/use-page-focus';
import { useTheme, type Theme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';

const MAIN_ID = 'main-content';

const themeCycle: Record<Theme, { next: Theme; icon: typeof Sun; label: string }> = {
  dark: { next: 'light', icon: Moon, label: 'Dark theme (switch to light)' },
  light: { next: 'system', icon: Sun, label: 'Light theme (switch to system)' },
  system: { next: 'dark', icon: Monitor, label: 'System theme (switch to dark)' },
};

function HeaderActions() {
  const { theme, setTheme } = useTheme();
  const { logout } = useAuth();
  const themeButton = themeCycle[theme];

  return (
    <div className="flex flex-1 justify-end">
      <Button
        variant="ghost"
        size="icon"
        className="rounded-full"
        onClick={() => setTheme(themeButton.next)}
        aria-label={themeButton.label}
        title={themeButton.label}
      >
        <themeButton.icon />
      </Button>
      <Button variant="ghost" size="icon" className="ml-2 rounded-full" onClick={logout} aria-label="Log out" title="Log out">
        <LogOut />
      </Button>
    </div>
  );
}

export default function AppLayout() {
  const { pathname } = useLocation();
  const mainRef = usePageFocus(pathname);

  const skipToContent = (event: MouseEvent) => {
    // Focus only: following the hash would add a history entry.
    event.preventDefault();
    mainRef.current?.focus();
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <a
        href={`#${MAIN_ID}`}
        onClick={skipToContent}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-foreground focus:outline-2 focus:outline-ring"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden w-64 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <SidebarNav />
      </aside>

      <div className="flex w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-background px-4">
          <MobileNav />
          <HeaderActions />
        </header>

        <main ref={mainRef} id={MAIN_ID} tabIndex={-1} className="relative flex-1 overflow-y-auto focus:outline-none">
          <div className="px-4 py-6 sm:px-6 md:px-8">
            {/* Both keep the sidebar and header mounted: while a page chunk loads, and when a page fails. */}
            <ErrorBoundary resetKey={pathname}>
              <Suspense fallback={<PageLoader />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}
