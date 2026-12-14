'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { Card, CardContent } from '@/components/ui/card';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { EmptyState } from '@/components/shared/EmptyState';
import { ClipboardList, PencilLine, Building2, XCircle, PauseCircle, PlayCircle, CheckCircle2, AlertTriangle, ArrowRightLeft, UserCheck, Send } from 'lucide-react';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'audit', label: 'Audits' },
  { value: 'details', label: 'Detail changes' },
];

// Icon + colour per event, so the timeline reads at a glance.
const look = (event) => {
  if (event.kind === 'details') {
    if (event.action === 'HOSPITAL_CREATED') return { Icon: Building2, tone: 'text-[var(--teal)]' };
    if (event.action === 'HOSPITAL_DEACTIVATED') return { Icon: XCircle, tone: 'text-red-600' };
    return { Icon: PencilLine, tone: 'text-gray-600' };
  }
  switch (event.action) {
    case 'PLANNED': return { Icon: ClipboardList, tone: 'text-[var(--teal)]' };
    case 'AWAITING_ACKNOWLEDGEMENT': return event.title.startsWith('Reassigned') ? { Icon: ArrowRightLeft, tone: 'text-amber-600' } : event.title === 'Audit resumed' ? { Icon: PlayCircle, tone: 'text-[var(--teal)]' } : { Icon: UserCheck, tone: 'text-gray-700' };
    case 'ACCEPTED': return { Icon: UserCheck, tone: 'text-[var(--teal)]' };
    case 'RESUMED': return { Icon: PlayCircle, tone: 'text-[var(--teal)]' };
    case 'IN_PROGRESS': return { Icon: PlayCircle, tone: 'text-blue-600' };
    case 'COMPLETED': return { Icon: CheckCircle2, tone: 'text-blue-600' };
    case 'SUBMITTED': return event.title.includes('Suspicious') ? { Icon: AlertTriangle, tone: 'text-red-600' } : { Icon: Send, tone: 'text-[var(--teal)]' };
    case 'ON_HOLD': return { Icon: PauseCircle, tone: 'text-amber-600' };
    case 'CANCELLED': return { Icon: XCircle, tone: 'text-red-600' };
    default: return { Icon: ClipboardList, tone: 'text-gray-600' };
  }
};

export function HospitalHistory({ hospitalId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    let alive = true;
    api.get(`/v1/hospitals/${hospitalId}/history`)
      .then((res) => { if (alive) setData(res); })
      .catch((err) => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [hospitalId]);

  const events = useMemo(() => (data?.events || []).filter((event) => filter === 'all' || event.kind === filter), [data, filter]);

  if (error) return <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700">{error}</div>;
  if (!data) return <LoadingSpinner />;

  const s = data.summary || {};
  const stats = [
    ['Audits', s.totalAudits], ['Submitted', s.submitted], ['Suspicious', s.suspicious], ['Cancelled', s.cancelled], ['Detail changes', s.detailChanges],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <div className={`text-xl font-semibold ${label === 'Suspicious' && value ? 'text-red-600' : 'text-gray-900'}`}>{value ?? 0}</div>
            <div className="text-xs text-gray-500">{label}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter history">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="tab"
            aria-selected={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${filter === f.value ? 'border-[var(--teal)] bg-[var(--teal)] text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {events.length === 0 ? (
        <EmptyState title="No history yet" description="Audits and changes to this hospital's details will appear here." />
      ) : (
        <Card className="!mb-0">
          <CardContent className="!p-0">
            <ol className="divide-y divide-gray-100">
              {events.map((event, index) => {
                const { Icon, tone } = look(event);
                const meta = [event.by && `by ${event.by}`, event.how].filter(Boolean).join(' · ');
                return (
                  <li key={`${event.at}-${index}`} className="flex gap-3 px-4 py-3 sm:px-5">
                    <Icon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${tone}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <p className="text-sm font-medium text-gray-900">
                          {event.title}
                          {event.auditNumber && (
                            <> · <Link href={`/admin/audits/${event.auditId}`} className="font-mono text-xs text-[var(--teal)] hover:underline">{event.auditNumber}</Link></>
                          )}
                        </p>
                        <time className="text-xs text-gray-500 whitespace-nowrap" dateTime={event.at}>{formatDateTime(event.at)}</time>
                      </div>
                      {meta && <p className="text-xs text-gray-500">{meta}</p>}
                      {event.detail && <p className="mt-1 text-sm text-gray-700 break-words">{event.detail}</p>}
                      {event.changes?.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 text-sm">
                          {event.changes.map((change) => (
                            <li key={change.field} className="text-gray-700 break-words">
                              <span className="text-gray-500">{change.label}:</span>{' '}
                              {change.from !== undefined && <><span className="line-through decoration-gray-400 text-gray-500">{change.from || '—'}</span>{' → '}</>}
                              <span className="font-medium text-gray-900">{change.to || '—'}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
