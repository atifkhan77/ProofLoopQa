import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Menu, X } from 'lucide-react';
import { useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import SidebarNav from './SidebarNav';

const DESKTOP = '(min-width: 48rem)'; // Tailwind `md`, where the fixed sidebar appears

/** Menu button and drawer below `md`. The dialog traps focus, closes on Escape and returns focus to the button. */
export default function MobileNav() {
  const [isOpen, setIsOpen] = useState(false);
  const { pathname } = useLocation();

  // Also covers the browser's back button.
  useEffect(() => setIsOpen(false), [pathname]);

  // An open drawer would stay behind as an invisible modal when the window grows.
  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP);
    const close = () => desktop.matches && setIsOpen(false);
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);

  return (
    <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation">
          <Menu aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 md:hidden" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-64 max-w-[85vw] flex-col bg-sidebar shadow-xl focus:outline-none md:hidden"
        >
          <Dialog.Title className="sr-only">Navigation</Dialog.Title>
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon" aria-label="Close navigation" className="absolute top-3 right-2 text-sidebar-foreground">
              <X aria-hidden="true" />
            </Button>
          </Dialog.Close>
          <SidebarNav onNavigate={() => setIsOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
