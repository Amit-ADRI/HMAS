'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { TeamSidebar } from '@/components/layout/TeamSidebar';
import { TeamTopNav } from '@/components/layout/TeamTopNav';
import { MobileNavProvider, RailBackdrop } from '@/components/layout/MobileNav';

export default function TeamLayout({ children }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && (!user || user.role !== 'TEAM_LEAD')) {
      router.replace('/login');
    }
  }, [user, loading, router]);

  if (loading || !user) return null;

  return (
    <MobileNavProvider>
      <div className="app-shell">
        <TeamSidebar />
        <RailBackdrop />
        <div className="app-main">
          <TeamTopNav />
          <main className="stage">
            {children}
          </main>
        </div>
      </div>
    </MobileNavProvider>
  );
}
