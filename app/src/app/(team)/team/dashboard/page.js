'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDate } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';
import { ArrowRight, CheckCircle2, RefreshCw, ShieldAlert, Users } from 'lucide-react';

// Closed audits: no further action by the team.
const CLOSED = ['SUBMITTED', 'CANCELLED'];

// Same tile style as the admin dashboard (number on top, label below).
function StatTile({ label, value, tone, href }) {
  return (
    <Link href={href} className="tile block transition-colors hover:bg-[var(--paper)]" style={{ textDecoration: 'none' }}>
      <div className={`num ${tone || ''}`}>{value}</div>
      <div className="lbl">{label}</div>
    </Link>
  );
}

const linkClass = 'text-sm font-medium text-[var(--teal)] hover:text-[var(--teal-deep)] whitespace-nowrap';

export default function TeamDashboardPage() {
  const { toast } = useToast();
  const [dashboard, setDashboard] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [dashboardResponse, assignmentResponse] = await Promise.all([api.get('/v1/dashboard/team-lead'), api.get('/v1/assignments/my-assignments?limit=100')]);
      setDashboard(dashboardResponse.data || dashboardResponse);
      setAssignments(assignmentResponse.assignments || []);
    } catch (error) {
      toast({ title: 'Could not load dashboard', description: error.message, variant: 'destructive' });
    } finally { setLoading(false); setRefreshing(false); }
  }, [toast]);
  useAutoRefresh(load);

  if (loading) return <LoadingSpinner fullPage />;
  const stats = dashboard?.stats || {};
  // Only this team's current assignments (moved/cancelled assignments are history).
  const current = assignments.filter((item) => item.audit && ['PENDING', 'ACCEPTED'].includes(item.status));
  const active = current.filter((item) => !CLOSED.includes(item.audit.status));
  // Next step for each open audit, in the order the backend allows: accept -> start -> continue -> submit.
  const actionQueue = active.filter((item) => (item.status === 'PENDING' && item.audit.status === 'AWAITING_ACKNOWLEDGEMENT') || (item.status === 'ACCEPTED' && ['ACCEPTED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(item.audit.status)));
  const recent = current.filter((item) => item.audit.status === 'SUBMITTED').slice(0, 6);
  // Only open audits still need attention; submitted ones are final.
  const suspiciousOpen = active.filter((item) => item.audit?.isSuspicious === true);
  // "Today" in India time, compared by calendar day.
  const istDay = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const targetToday = istDay(new Date());
  const dueToday = active.filter((item) => item.audit?.targetDate && istDay(item.audit.targetDate) === targetToday).length;
  const openHref = (item) => ['IN_PROGRESS', 'COMPLETED'].includes(item.audit?.status) ? `/team/audits/${item.audit._id || item.audit.id}` : `/team/assignments/${item._id || item.id}`;
  const actionLabel = (item) => item.status === 'PENDING' ? 'Review assignment' : item.audit?.status === 'IN_PROGRESS' ? 'Continue audit' : item.audit?.status === 'COMPLETED' ? 'Submit final report' : 'Start audit';

  return (
    <div className="space-y-6">
      <div className="stage-head flex flex-wrap items-start justify-between gap-4" style={{ marginBottom: 0 }}>
        <div className="min-w-0">
          <div className="eyebrow">Team Lead</div>
          <h1 style={{ margin: '2px 0 4px', fontSize: 26 }}>Dashboard</h1>
          <p style={{ color: 'var(--ink-soft)', fontSize: 13.5, margin: 0, lineHeight: 1.5 }}>Accept assignments, complete the hospital assessment, and submit the same-day report.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => { setRefreshing(true); load(); }} disabled={refreshing}>
          <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[3px] border border-[var(--line)] bg-[var(--line)] xl:grid-cols-4">
        <StatTile label="Awaiting acceptance" value={stats.newAssignments || 0} tone={stats.newAssignments > 0 ? 'amber' : ''} href="/team/assignments" />
        <StatTile label="Active audits" value={active.length} href="/team/audits" />
        <StatTile label="Due today" value={dueToday} tone={dueToday > 0 ? 'amber' : ''} href="/team/audits" />
        <StatTile label="Overdue" value={stats.overdue || 0} tone={stats.overdue > 0 ? 'rose' : ''} href="/team/audits" />
      </div>

      {suspiciousOpen.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[3px] border border-red-200 bg-red-50 p-4">
          <div className="flex min-w-0 items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--rose)]" />
            <div className="min-w-0">
              <p className="font-semibold text-red-900">{suspiciousOpen.length} open audit{suspiciousOpen.length > 1 ? 's' : ''} marked suspicious</p>
              <p className="mt-0.5 text-sm text-red-800">Complete the assessment and submit the report before the day closes.</p>
            </div>
          </div>
          <Link href="/team/audits"><Button size="sm" variant="outline" className="border-red-300 bg-white text-red-800">View audits</Button></Link>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">Action queue</CardTitle>
              <p className="mt-1 text-sm text-[var(--ink-soft)]">The items that need your attention now.</p>
            </div>
            <Link href="/team/assignments" className={linkClass}>All assignments</Link>
          </CardHeader>
          <CardContent>
            {actionQueue.length === 0 ? (
              <div className="rounded-[3px] border border-dashed border-[var(--line)] p-8 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-[var(--teal)]" />
                <p className="mt-3 font-medium text-[var(--ink)]">Your action queue is clear</p>
                <p className="mt-1 text-sm text-[var(--ink-soft)]">New assignments will appear here automatically.</p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--line-soft)] rounded-[3px] border border-[var(--line)]">
                {actionQueue.slice(0, 8).map((item) => (
                  <div key={item._id || item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-[var(--ink)]">{item.hospital?.facilityName || 'Hospital'}</p>
                      <p className="mt-0.5 text-xs text-[var(--ink-soft)]">{item.audit?.auditNumber} · {item.hospital?.district || 'Bihar'} · Target assigned {formatDate(item.audit?.targetDate)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={item.audit?.status || item.status} />
                      <Link href={openHref(item)}><Button size="sm">{actionLabel(item)}<ArrowRight className="ml-2 h-3.5 w-3.5" /></Button></Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Users className="h-4 w-4" />Team status</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line-soft)] pb-3">
              <span className="text-sm text-[var(--ink-soft)]">Current team</span>
              <span className="truncate font-semibold text-[var(--ink)]">{dashboard?.team?.teamName || 'No active team'}</span>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line-soft)] pb-3">
              <span className="text-sm text-[var(--ink-soft)]">Availability</span>
              <span className="rounded-full bg-[#e3f0eb] px-2.5 py-0.5 text-xs font-medium text-[var(--teal-deep)]">{dashboard?.team?.availability || 'Not set'}</span>
            </div>
            <div className="flex items-center justify-between gap-3 pb-1">
              <span className="text-sm text-[var(--ink-soft)]">Team members</span>
              <span className="font-semibold text-[var(--ink)]">{dashboard?.team?.memberCount || 0}</span>
            </div>
            <Link href="/team/members" className="block"><Button variant="outline" className="w-full">Manage team members</Button></Link>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="text-base">Recent reports</CardTitle>
            <p className="mt-1 text-sm text-[var(--ink-soft)]">Final reports submitted by your team.</p>
          </div>
          <Link href="/team/audits" className={linkClass}>View all audits</Link>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? <p className="py-5 text-center text-sm text-[var(--ink-soft)]">No reports submitted yet.</p> : (
            <div className="divide-y divide-[var(--line-soft)] rounded-[3px] border border-[var(--line)]">
              {recent.map((item) => (
                <div key={item._id || item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-[var(--ink)]">{item.hospital?.facilityName || 'Hospital'}</p>
                    <p className="mt-0.5 text-xs text-[var(--ink-soft)]">{item.audit?.auditNumber} · Target assigned {formatDate(item.audit?.targetDate)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={item.audit?.status} />
                    <Link href={`/team/audits/${item.audit?._id || item.audit?.id}`}><Button size="sm" variant="outline">Open</Button></Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
