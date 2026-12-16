'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ShowCauseButton, ShowCauseDialog, ShowCauseSummary, canSendShowCause } from '@/components/audits/ShowCause';
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileArchive, FileText, Loader2, X } from 'lucide-react';

const humanize = (value) => String(value || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export function AssessmentPill({ value }) {
  if (value === true) return <span className="rx-pill sus">Suspicious</span>;
  if (value === false) return <span className="rx-pill gen">Genuine</span>;
  return <span className="rx-pill na">Not recorded</span>;
}

function KV({ items }) {
  const shown = items.filter(([, value]) => value !== undefined && value !== null && value !== '');
  if (!shown.length) return <p style={{ fontSize: 13, color: 'var(--ink-soft)', margin: 0 }}>No details recorded.</p>;
  return <dl className="rx-kv">{shown.map(([label, value]) => <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

async function saveDownload(path, filename) {
  const blob = await api.download(path);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}

/**
 * Side panel showing everything known about one submitted report.
 * `row` is the explorer row (rendered instantly); full detail loads in the background.
 */
export function ReportDetailDrawer({ row, onClose, onPrev, onNext, onChanged }) {
  const auditId = row?._id;
  const [detail, setDetail] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [showCauseOpen, setShowCauseOpen] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!auditId) return undefined;
    let cancelled = false;
    setLoading(true); setError(''); setTimeline([]);
    Promise.all([api.get(`/v1/audits/${auditId}`), api.get(`/v1/audits/${auditId}/timeline`).catch(() => ({ timeline: [] }))])
      .then(([auditRes, timelineRes]) => { if (!cancelled) { setDetail(auditRes); setTimeline(timelineRes.timeline || []); } })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [auditId, reload]);
  // A different report: forget the previous one's details.
  useEffect(() => { setDetail(null); setShowCauseOpen(false); }, [auditId]);

  useEffect(() => {
    if (!row) return undefined;
    const onKey = (event) => {
      // Leave keys alone while the Show Cause form is open or the user is typing.
      if (showCauseOpen || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowDown' || event.key === 'j') { event.preventDefault(); onNext?.(); }
      if (event.key === 'ArrowUp' || event.key === 'k') { event.preventDefault(); onPrev?.(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [row, onClose, onNext, onPrev, showCauseOpen]);

  if (!row) return null;

  const audit = detail?.audit || {};
  const hospital = audit.hospital || row.hospital || {};
  const assignment = detail?.assignment;
  // Started = when the team pressed Start (no separate scheduling step).
  const startedEvent = [...timeline].reverse().find((event) => event.action === 'AUDIT_STARTED');
  const startedAt = startedEvent?.details?.startedAt || startedEvent?.timestamp || row.startedAt;
  const report = detail?.report;
  const auditForShowCause = detail?.audit ? { ...detail.audit, auditNumber: detail.audit.auditNumber || row.auditNumber } : null;
  const evidence = detail?.evidence || [];
  const safeNumber = String(row.auditNumber || 'audit').replace(/[^a-z0-9-_]/gi, '_');

  const download = async (key, path, filename) => {
    setBusy(key);
    try { await saveDownload(path, filename); } catch (err) { setError(err.message); } finally { setBusy(''); }
  };

  return <>
    <div className="rx-drawer-backdrop" onClick={onClose} />
    <aside className="rx-drawer" role="dialog" aria-label={`Report ${row.auditNumber}`}>
      <div className="rx-drawer-head">
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="mono" style={{ color: 'var(--ink-soft)' }}>{row.auditNumber}</div>
            <h2 style={{ fontSize: 19, margin: '4px 0 6px', color: 'var(--ink)' }}>{hospital.facilityName || 'Hospital'}</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--ink-soft)' }}>
              <AssessmentPill value={row.isSuspicious} />
              <span>{[hospital.district, hospital.state].filter(Boolean).join(', ')}</span>
              <span>· Submitted {formatDateTime(row.submittedAt)}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
            <button className="btn-icon btn-ghost" title="Previous (↑)" onClick={onPrev} disabled={!onPrev} style={{ background: 'none', cursor: onPrev ? 'pointer' : 'default', opacity: onPrev ? 1 : 0.3 }}><ChevronLeft size={16} /></button>
            <button className="btn-icon btn-ghost" title="Next (↓)" onClick={onNext} disabled={!onNext} style={{ background: 'none', cursor: onNext ? 'pointer' : 'default', opacity: onNext ? 1 : 0.3 }}><ChevronRight size={16} /></button>
            <button className="btn-icon btn-ghost" title="Close (Esc)" onClick={onClose} style={{ background: 'none', cursor: 'pointer' }}><X size={16} /></button>
          </div>
        </div>
        <div className="rx-actions">
          {canSendShowCause(auditForShowCause) && <ShowCauseButton onClick={() => setShowCauseOpen(true)} />}
          <Link href={`/admin/audits/${row._id}`}><Button size="sm" variant="outline"><ExternalLink className="mr-2 h-3.5 w-3.5" />Full audit</Button></Link>
          <Button size="sm" variant="outline" disabled={busy === 'pdf'} onClick={() => download('pdf', `/v1/reports/${row._id}/pdf`, `${safeNumber}.pdf`)}>
            {busy === 'pdf' ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <FileText className="mr-2 h-3.5 w-3.5" />}PDF summary
          </Button>
          {(row.hasFile || report?.uploadedFile?.filename) && (
            <Button size="sm" variant="outline" disabled={busy === 'file'} onClick={() => download('file', `/v1/reports/${row._id}/download-file`, report?.uploadedFile?.originalName || row.uploadedFile?.originalName || `${safeNumber}-report`)}>
              {busy === 'file' ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-2 h-3.5 w-3.5" />}Report file
            </Button>
          )}
          {evidence.length > 0 && (
            <Button size="sm" variant="outline" disabled={busy === 'zip'} onClick={() => download('zip', `/v1/reports/${row._id}/evidence-package`, `${safeNumber}-evidence.zip`)}>
              {busy === 'zip' ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <FileArchive className="mr-2 h-3.5 w-3.5" />}Evidence ({evidence.length})
            </Button>
          )}
        </div>
      </div>

      <div className="rx-drawer-body">
        {error && <div style={{ margin: '14px 0 0', padding: '8px 12px', background: '#f6e4e2', color: '#7a3530', fontSize: 13, borderRadius: 3 }}>{error}</div>}

        <section className="rx-section">
          <h3>Assessment</h3>
          <div style={{ padding: '10px 12px', borderRadius: 3, background: row.isSuspicious ? '#f6e4e2' : row.isSuspicious === false ? '#e2f0eb' : 'var(--paper)', fontSize: 13.5 }}>
            <strong>{row.isSuspicious ? 'Suspicious hospital' : row.isSuspicious === false ? 'Genuine hospital' : 'Assessment not recorded'}</strong>
            <p style={{ margin: '4px 0 0', color: 'var(--ink)' }}>{row.suspicionRemarks || <span style={{ color: 'var(--ink-soft)' }}>No remarks recorded.</span>}</p>
          </div>
          <div style={{ marginTop: 10 }}>
            <KV items={[
              ['Submitted by', row.submittedBy],
              ['Submitted on', formatDateTime(row.submittedAt)],
              ['Report file', row.uploadedFile?.originalName ? `${row.uploadedFile.originalName}${row.uploadedFile.size ? ` (${Math.round(row.uploadedFile.size / 1024)} KB)` : ''}` : 'Not attached'],
              ['Turnaround', row.turnaroundDays == null ? null : row.turnaroundDays < 1 ? 'Same day' : `${row.turnaroundDays} days from assignment`],
            ]} />
          </div>
        </section>

        {detail?.audit && (
          <section className="rx-section">
            <h3>Show Cause</h3>
            {audit.showCause?.recordId ? (
              <div style={{ padding: '10px 12px', borderRadius: 3, background: '#e6eef8', color: '#1e3a5f', fontSize: 13 }}>
                <strong>Sent to Show Cause</strong>
                <p style={{ margin: '4px 0 0' }}><ShowCauseSummary showCause={audit.showCause} /></p>
                <p style={{ margin: '2px 0 0', fontSize: 12, opacity: 0.8 }}>Show Cause record ID: {audit.showCause.recordId}</p>
              </div>
            ) : <p style={{ fontSize: 13, color: 'var(--ink-soft)', margin: 0 }}>Not sent to Show Cause.</p>}
          </section>
        )}

        <section className="rx-section">
          <h3>Hospital</h3>
          <KV items={[
            ['Facility ID', hospital.facilityId],
            ['Type', [hospital.hospitalType, hospital.facilityType].filter(Boolean).join(' · ')],
            ['District / State', [hospital.district, hospital.state].filter(Boolean).join(', ')],
            ['Beds', hospital.totalBedStrength],
            ['Nodal officer', hospital.nodalOfficerName],
            ['Phone', hospital.nodalOfficerNumber],
            ['Email', hospital.nodalOfficerEmail],
            ['Address', [hospital.address, hospital.pinCode].filter(Boolean).join(' - ')],
            ['Last audit result', hospital.lastAuditResult],
          ]} />
        </section>

        <section className="rx-section">
          <h3>Audit</h3>
          <KV items={[
            ['Audit type', row.auditType],
            ['Reason', audit.reason || row.reason],
            ['Instructions', audit.instructions],
            ['Created', formatDateTime(row.createdAt)],
            ['Created by', audit.createdBy?.name || (audit.source === 'API' ? 'External API' : undefined)],
            ['Target assigned', formatDate(row.targetDate)],
            ['Batch', row.auditBatchId],
          ]} />
        </section>

        <section className="rx-section">
          <h3>Team</h3>
          <KV items={[
            ['Team', row.team?.teamName ? `${row.team.teamName}${row.team.teamId ? ` (${row.team.teamId})` : ''}` : null],
            ['Team lead', row.teamLead],
            ['Assigned', formatDateTime(row.assignedAt)],
            ['Accepted', row.acknowledgedAt ? formatDateTime(row.acknowledgedAt) : null],
            ['Audit started', startedAt ? formatDateTime(startedAt) : 'Not started'],
            ['Assigned by', assignment?.assignedBy?.name],
          ]} />
        </section>

        <section className="rx-section">
          <h3>Activity</h3>
          {loading ? <div style={{ fontSize: 13, color: 'var(--ink-soft)', display: 'flex', alignItems: 'center', gap: 8 }}><Loader2 className="h-4 w-4 animate-spin" />Loading history…</div>
            : timeline.length === 0 ? <p style={{ fontSize: 13, color: 'var(--ink-soft)', margin: 0 }}>No activity recorded.</p>
              : <div className="timeline">
                {[...timeline].reverse().map((event, index, all) => (
                  <div className="timeline-item" key={`${event.action}-${index}`} style={{ gridTemplateColumns: '92px 16px 1fr' }}>
                    <div className="timeline-time">{formatDateTime(event.timestamp)}</div>
                    <div className="timeline-dot"><span className="dot" style={event.action === 'REPORT_SUBMITTED' ? { background: 'var(--teal-deep)', width: 10, height: 10 } : undefined} />{index < all.length - 1 && <span className="line" />}</div>
                    <div className="timeline-body">
                      <div className="action">{humanize(event.action)}</div>
                      <div className="by">{event.performedBy?.name || 'System'}{event.details?.reason ? ` · ${event.details.reason}` : ''}{event.details?.remarks ? ` · ${event.details.remarks}` : ''}</div>
                    </div>
                  </div>
                ))}
              </div>}
        </section>
      </div>
    </aside>
    <ShowCauseDialog audit={auditForShowCause} open={showCauseOpen} onClose={() => setShowCauseOpen(false)} onSent={() => { setReload((n) => n + 1); onChanged?.(); }} aboveDrawer />
  </>;
}
