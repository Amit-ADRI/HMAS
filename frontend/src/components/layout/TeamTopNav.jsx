'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell } from 'lucide-react';
import { api } from '@/lib/api';
import { teamTitle } from './navMatch';
import { MenuButton } from './MobileNav';

// Slim top bar for the team lead portal, matching the admin one: page title, menu (phones), bell.
export function TeamTopNav() {
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    api.get('/v1/notifications/unread-count')
      .then((d) => setUnread(d.unreadCount || d.count || 0))
      .catch(() => {});
  }, [pathname]);

  return (
    <div className="topnav">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <MenuButton />
        <span className="topnav-title">{teamTitle(pathname)}</span>
      </div>
      <Link href="/team/notifications" aria-label="Notifications" style={{ position: 'relative', color: 'var(--ink-soft)', display: 'flex' }}>
        <Bell size={18} />
        {unread > 0 && (
          <span style={{
            position: 'absolute', top: -5, right: -6,
            background: 'var(--rose)', color: '#fff',
            fontSize: 10, fontWeight: 700,
            borderRadius: '50%', width: 16, height: 16,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>{unread > 9 ? '9+' : unread}</span>
        )}
      </Link>
    </div>
  );
}
