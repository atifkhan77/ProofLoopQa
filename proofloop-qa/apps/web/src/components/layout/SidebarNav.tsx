import { Link, useLocation } from 'react-router';
import { activeNavPath, navigation } from '@/config/navigation';
import { cn } from '@/lib/utils';

interface SidebarNavProps {
  /** Called on every link click, also for the link of the current page (which changes no route). */
  onNavigate?: () => void;
}

export default function SidebarNav({ onNavigate }: SidebarNavProps) {
  const { pathname } = useLocation();
  const activePath = activeNavPath(pathname);

  return (
    <>
      <div className="flex h-16 shrink-0 items-center justify-center border-b border-sidebar-border">
        <span className="bg-linear-to-r from-accent-blue to-accent-purple bg-clip-text text-xl font-bold text-transparent">
          PROOFLOOP QA
        </span>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-4" aria-label="Main">
        {navigation.map((item) => {
          const isActive = item.path === activePath;
          // "page" is the page itself; "true" marks the section of a page below it.
          const current = item.path === pathname ? 'page' : isActive ? 'true' : undefined;
          return (
            <Link
              key={item.path}
              to={item.path}
              onClick={onNavigate}
              aria-current={current}
              className={cn(
                'group flex items-center rounded-md px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                isActive
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              )}
            >
              <item.icon
                aria-hidden="true"
                className={cn('mr-3 h-5 w-5 shrink-0', isActive ? 'text-accent-cyan' : 'text-sidebar-foreground group-hover:text-accent-cyan')}
              />
              {item.name}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
