'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { AdminTopNav } from '@/components/layout/AdminTopNav';
import { MobileNavProvider, RailBackdrop } from '@/components/layout/MobileNav';

export default function AdminLayout({ children }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && (!user || user.role !== 'ADMIN')) {
      router.replace('/login');
    }
  }, [user, loading, router]);

  if (loading || !user) return null;

  return (
    <MobileNavProvider>
      <div className="app-shell">
        <AdminSidebar />
        <RailBackdrop />
        <div className="app-main">
          <AdminTopNav />
          <main className="stage">
            {children}
          </main>
        </div>
      </div>
    </MobileNavProvider>
  );
}
