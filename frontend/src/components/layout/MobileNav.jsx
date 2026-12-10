'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';

// Open/closed state of the sidebar drawer on phones and tablets (under 900px).
// On wider screens the sidebar is always visible and this state is ignored.
const MobileNavContext = createContext({ open: false, setOpen: () => {} });

export function MobileNavProvider({ children }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // Close the drawer whenever the page changes.
  useEffect(() => { setOpen(false); }, [pathname]);
  // Esc closes it too.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return <MobileNavContext.Provider value={{ open, setOpen }}>{children}</MobileNavContext.Provider>;
}

export const useMobileNav = () => useContext(MobileNavContext);

// Hamburger shown in the top bar on small screens only (see .menu-btn in globals.css).
export function MenuButton() {
  const { open, setOpen } = useMobileNav();
  return (
    <button type="button" className="menu-btn" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
      <Menu size={20} />
    </button>
  );
}

// Dark backdrop behind the open drawer; tapping it closes the drawer.
export function RailBackdrop() {
  const { open, setOpen } = useMobileNav();
  return <div className={`rail-backdrop ${open ? 'open' : ''}`} onClick={() => setOpen(false)} aria-hidden="true" />;
}
