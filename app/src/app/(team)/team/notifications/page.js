'use client';
import { useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/shared/PageHeader';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { formatDateTime } from '@/lib/utils';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { Bell, CheckCheck, ChevronRight, Circle } from 'lucide-react';

// Readable names for notification types (anything else is shown in sentence case).
const TYPE_LABELS = {
  NEW_ASSIGNMENT: 'New assignment',
  ASSIGNMENT_CANCELLED: 'Assignment cancelled',
  REASSIGNMENT_REQUESTED: 'Reassignment requested',
  REASSIGNMENT_APPROVED: 'Reassigned',
  REPORT_SUBMITTED: 'Report submitted',
  REPORT_RETURNED: 'Report returned',
  REPORT_APPROVED: 'Report approved',
  AUDIT_ON_HOLD: 'Audit on hold',
};
const typeLabel = (type) => TYPE_LABELS[type] || String(type).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
// Where a notification leads, if anywhere.
// A cancelled audit is closed to the team, so its notice has nothing to open.
const targetHref = (n) => n.type !== 'AUDIT_CANCELLED' && n.relatedEntityId && ({ Assignment: `/team/assignments/${n.relatedEntityId}`, Audit: `/team/audits/${n.relatedEntityId}` })[n.relatedEntity];

export default function TeamNotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const { toast } = useToast();
  const router = useRouter();
  // Spinner only on first load / filter change; background refreshes update in place.
  const shownFilter = useRef(null);

  const fetchNotifications = useCallback(async () => {
    if (shownFilter.current !== filter) setLoading(true);
    try {
      const params = filter === 'unread' ? '?isRead=false' : '';
      const res = await api.get(`/v1/notifications${params}`);
      setNotifications(res.notifications || []);
      setError('');
      shownFilter.current = filter;
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useAutoRefresh(fetchNotifications);

  const markAllRead = async () => {
    try {
      await api.patch('/v1/notifications/mark-all-read', {});
      toast({ title: 'All notifications marked as read' });
      fetchNotifications();
    } catch {}
  };

  const markRead = async (id) => {
    try {
      await api.patch(`/v1/notifications/${id}/read`, {});
      setNotifications((prev) =>
        prev.map((n) => (n._id === id || n.id === id) ? { ...n, isRead: true, read: true } : n)
      );
    } catch {}
  };

  const unreadCount = notifications.filter((n) => !n.isRead && !n.read).length;
  const openNotification = async (notification) => {
    const id = notification._id || notification.id;
    if (!notification.isRead && !notification.read) await markRead(id);
    const href = targetHref(notification);
    if (href) router.push(href);
  };

  return (
    <div>
      <PageHeader title="Notifications" description={`${unreadCount} unread`}>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={markAllRead}>
            <CheckCheck className="w-4 h-4 mr-2" />Mark all read
          </Button>
        )}
      </PageHeader>

      <div className="flex gap-2 mb-6">
        {['all', 'unread'].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-4 py-2 rounded-[3px] border text-sm font-medium transition-colors ${
              filter === f
                ? 'border-[var(--teal-deep)] bg-[var(--teal-deep)] text-white'
                : 'border-[var(--line)] bg-[var(--white)] text-[var(--ink-soft)] hover:bg-[var(--paper)]'
            }`}
          >
            {f === 'all' ? 'All' : 'Unread'}
            {f === 'unread' && unreadCount > 0 && (
              <span className="ml-2 rounded-full bg-[var(--rose)] px-1.5 py-0.5 text-xs text-white">{unreadCount}</span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : error ? (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm">{error}</div>
      ) : notifications.length === 0 ? (
        <EmptyState title="No notifications" icon={Bell} description={filter === 'unread' ? 'No unread notifications' : 'No notifications'} />
      ) : (
        <div className="space-y-2">
          {notifications.map((n) => {
            const nId = n._id || n.id;
            const isRead = n.isRead || n.read;
            const href = targetHref(n);
            return (
              <Card
                key={nId}
                className={`!mb-0 !p-0 transition-colors ${href || !isRead ? 'cursor-pointer hover:bg-[var(--paper)]' : ''} ${!isRead ? 'border-l-[3px] !border-l-[var(--teal)]' : ''}`}
                onClick={() => openNotification(n)}
              >
                <CardContent className="flex items-start gap-3 px-4 py-3">
                  <div className={`mt-1 flex-shrink-0 ${!isRead ? 'text-[var(--teal)]' : 'text-gray-300'}`}>
                    <Circle className={`w-3 h-3 ${!isRead ? 'fill-current' : ''}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm ${!isRead ? 'font-semibold text-gray-900' : 'font-medium text-gray-700'}`}>
                          {n.title || n.message}
                        </p>
                        {n.message && n.title && (
                          <p className="text-xs text-gray-500 mt-0.5">{n.message}</p>
                        )}
                        {n.type && (
                          <Badge variant="outline" className="mt-1.5 text-xs font-normal">{typeLabel(n.type)}</Badge>
                        )}
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-2">
                        {!isRead && <Badge className="border-0 bg-[#e3f0eb] text-xs text-[var(--teal-deep)]">New</Badge>}
                        <p className="text-xs text-[var(--ink-soft)]">{formatDateTime(n.createdAt)}</p>
                        {href && <ChevronRight className="h-4 w-4 text-[var(--ink-soft)]" />}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
