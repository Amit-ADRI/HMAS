'use client';
import { useCallback, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { PageHeader } from '@/components/shared/PageHeader';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDate, formatDateTime } from '@/lib/utils';
import { ArrowLeft, CheckCircle, Send, ShieldAlert, ShieldCheck, Loader2, Download, FileText, Upload, File, Lock } from 'lucide-react';

export default function TeamAuditPage() {
  const { id } = useParams();
  const { toast } = useToast();
  const [audit, setAudit] = useState(null); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [remarks, setRemarks] = useState('');
  // True while the lead has typed remarks that are not saved yet; auto-refresh must not overwrite them.
  const remarksDirty = useRef(false); const [loadError, setLoadError] = useState('');
  const [uploading, setUploading] = useState(false); const [uploadedFile, setUploadedFile] = useState(null); const [confirmOpen, setConfirmOpen] = useState(false);
  const fetchAudit = useCallback(async () => { try { const res = await api.get(`/v1/audits/${id}`); const loadedAudit = { ...res.audit, report: res.report }; setAudit(loadedAudit); setLoadError(''); if (!remarksDirty.current) setRemarks(loadedAudit.suspicionRemarks || ''); if (res.report?.uploadedFile) setUploadedFile(res.report.uploadedFile); } catch (error) { setLoadError(error.message); } finally { setLoading(false); } }, [id]);
  useAutoRefresh(fetchAudit);
  const assess = async (isSuspicious) => { setSaving(true); try { const res = await api.post(`/v1/audits/${id}/assessment`, { isSuspicious, remarks }); remarksDirty.current = false; setAudit((current) => ({ ...current, isSuspicious: res.audit.isSuspicious, suspicionRemarks: res.audit.suspicionRemarks })); toast({ title: 'Assessment saved' }); } catch (error) { toast({ title: 'Could not save assessment', description: error.message, variant: 'destructive' }); } finally { setSaving(false); } };
  const complete = async () => { setSaving(true); try { if (remarksDirty.current && typeof audit.isSuspicious === 'boolean') { await api.post(`/v1/audits/${id}/assessment`, { isSuspicious: audit.isSuspicious, remarks }); remarksDirty.current = false; } await api.post(`/v1/reports/${id}/complete`, {}); toast({ title: 'Audit completed' }); fetchAudit(); } catch (error) { toast({ title: 'Could not complete audit', description: error.message, variant: 'destructive' }); } finally { setSaving(false); } };
  const submit = async () => { setSaving(true); try { await api.post(`/v1/reports/${id}/submit`, {}); setConfirmOpen(false); toast({ title: 'Final report submitted', description: 'The audit is now closed and locked.' }); fetchAudit(); } catch (error) { toast({ title: 'Could not submit report', description: error.message, variant: 'destructive' }); } finally { setSaving(false); } };
  const downloadPdf = async (dlPath, suffix) => { try { const blob = await api.download(dlPath); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${audit.auditNumber}-${suffix}.pdf`; link.click(); URL.revokeObjectURL(link.href); } catch (error) { toast({ title: 'Could not download PDF', description: error.message, variant: 'destructive' }); } };
  const handleUploadReport = async (e) => { const file = e.target.files?.[0]; if (!file) return; setUploading(true); try { const fd = new FormData(); fd.append('file', file); const res = await api.upload(`/v1/reports/${id}/upload`, fd); setUploadedFile({ originalName: file.name, size: file.size }); toast({ title: 'Report uploaded', description: res.message }); } catch (error) { toast({ title: 'Upload failed', description: error.message, variant: 'destructive' }); } finally { setUploading(false); e.target.value = ''; } };
  if (loading) return <LoadingSpinner fullPage />;
  if (!audit) return <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError || 'This audit could not be loaded.'} <Link href="/team/audits" className="underline">Back to audits</Link></div>;
  const editable = audit.status === 'IN_PROGRESS'; const assessed = typeof audit.isSuspicious === 'boolean';
  const isSubmitted = audit.status === 'SUBMITTED';
  const canUpload = ['IN_PROGRESS', 'COMPLETED'].includes(audit.status);
  const submittedAt = audit.report?.submittedAt || audit.report?.versions?.[audit.report.currentVersion - 1]?.submittedAt;

  // Key facts shown at the top in every state, so a submitted audit is not just a lock notice.
  const summary = [
    ['Hospital', audit.hospital?.facilityName],
    ['Facility ID', audit.hospital?.facilityId],
    ['District', audit.hospital?.district],
    ['Audit type', audit.auditType],
    ['Target assigned', audit.targetDate ? formatDate(audit.targetDate) : null],
    ...(isSubmitted ? [['Submitted on', submittedAt ? formatDateTime(submittedAt) : null]] : []),
    ['Result', assessed ? (audit.isSuspicious ? 'Suspicious' : 'Genuine') : 'Not assessed yet'],
  ];

  return <div>
    <PageHeader title={`Audit: ${audit.auditNumber}`} description={audit.hospital?.facilityName}>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => downloadPdf(`/v1/audits/${id}/order-pdf`, 'audit-order')}><Download className="mr-2 h-4 w-4" />Audit Order</Button>
        <Link href="/team/audits"><Button variant="outline" size="sm"><ArrowLeft className="mr-2 h-4 w-4" />Back</Button></Link>
      </div>
    </PageHeader>

    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base">Same-day Audit Assessment</CardTitle>
          <StatusBadge status={audit.status} />
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-[3px] border border-[var(--line)] bg-[var(--paper)] p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {summary.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-[var(--ink-soft)]">{label}</dt>
              <dd className={`truncate font-medium ${label === 'Result' && assessed ? (audit.isSuspicious ? 'text-[var(--rose)]' : 'text-[var(--teal-deep)]') : 'text-[var(--ink)]'}`} title={value || ''}>{value || '-'}</dd>
            </div>
          ))}
        </dl>
        {isSubmitted ? (
          <div className="flex items-start gap-3 rounded border border-slate-300 bg-slate-50 p-4 text-sm text-slate-800">
            <Lock className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <div>
              <strong>Final report submitted{submittedAt ? ` on ${formatDateTime(submittedAt)}` : ''}.</strong>
              <p className="mt-1 text-slate-600">This audit is closed. The assessment and report file are locked and can no longer be changed.</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-600">After inspecting the hospital, record whether it appears suspicious. This is the only assessment required before completing and submitting the audit.</p>
        )}

        {editable && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button variant={audit.isSuspicious === true ? 'destructive' : 'outline'} className="h-auto justify-start p-4" onClick={() => assess(true)} disabled={saving}><ShieldAlert className="mr-3 h-5 w-5" /><span><strong>Suspicious</strong><br /><small>Mark when there is a concern requiring attention.</small></span></Button>
            <Button variant={audit.isSuspicious === false ? 'default' : 'outline'} className={`h-auto justify-start p-4 ${audit.isSuspicious === false ? 'bg-green-600 hover:bg-green-700' : ''}`} onClick={() => assess(false)} disabled={saving}><ShieldCheck className="mr-3 h-5 w-5" /><span><strong>Genuine</strong><br /><small>Mark when no concern is identified.</small></span></Button>
          </div>
          <Textarea value={remarks} onChange={(event) => { remarksDirty.current = true; setRemarks(event.target.value); }} placeholder="Optional remarks about the assessment" rows={3} />
          <Button variant="outline" onClick={() => assess(Boolean(audit.isSuspicious))} disabled={saving || !assessed}>Save remarks</Button>
        </>}
        {!editable && assessed && (
          <div className={`rounded border p-4 ${audit.isSuspicious ? 'border-red-200 bg-red-50 text-red-800' : 'border-green-200 bg-green-50 text-green-800'}`}>
            <strong>{audit.isSuspicious ? 'Suspicious hospital' : 'Genuine hospital'}</strong>
            {audit.suspicionRemarks && <p className="mt-1 text-sm">{audit.suspicionRemarks}</p>}
          </div>
        )}

        {(canUpload || uploadedFile) && <div style={{ border: '1px solid var(--line)', borderRadius: 3, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: uploadedFile ? 10 : 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Upload size={16} style={{ color: 'var(--ink-soft)' }} /><span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>Audit Report File</span></div>
            {canUpload && <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--teal-deep)', cursor: 'pointer', padding: '6px 12px', border: '1px solid var(--line)', borderRadius: 3, background: 'var(--white)' }}><Upload size={13} />{uploading ? 'Uploading…' : uploadedFile ? 'Replace file' : 'Upload PDF / Excel'}<input type="file" accept=".pdf,.xlsx,.xls,.doc,.docx" onChange={handleUploadReport} style={{ display: 'none' }} disabled={uploading} /></label>}
          </div>
          {uploadedFile && <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'var(--paper)', borderRadius: 3, fontSize: 12.5 }}><File size={14} style={{ color: 'var(--teal)', flexShrink: 0 }} /><span style={{ color: 'var(--ink)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{uploadedFile.originalName}</span><span style={{ color: 'var(--ink-soft)', flexShrink: 0 }}>{uploadedFile.size ? `${(uploadedFile.size / 1024).toFixed(0)} KB` : ''}</span></div>}
        </div>}

        {editable && <Button className="w-full" onClick={complete} disabled={saving || !assessed}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-2 h-4 w-4" />}Complete Audit</Button>}
        {audit.status === 'COMPLETED' && <Button className="w-full" onClick={() => setConfirmOpen(true)} disabled={saving}><Send className="mr-2 h-4 w-4" />Submit Final Report</Button>}
        {['COMPLETED', 'SUBMITTED'].includes(audit.status) && <Button variant="outline" className="w-full" onClick={() => downloadPdf(`/v1/reports/${id}/pdf`, 'report')}><FileText className="mr-2 h-4 w-4" />Download PDF Report</Button>}
      </CardContent>
    </Card>

    <Dialog open={confirmOpen} onOpenChange={(open) => { if (!saving) setConfirmOpen(open); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Submit final report?</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm text-gray-700">
          <p>Submission is <strong>final</strong>. Once submitted, the audit is closed. The assessment and the report file cannot be edited, returned or reopened.</p>
          <div className="space-y-1 rounded border bg-gray-50 p-3">
            <p><span className="text-gray-500">Hospital:</span> <strong>{audit.hospital?.facilityName}</strong></p>
            <p><span className="text-gray-500">Assessment:</span> <strong className={audit.isSuspicious ? 'text-red-700' : 'text-green-700'}>{audit.isSuspicious ? 'Suspicious' : 'Genuine'}</strong></p>
            {audit.suspicionRemarks && <p><span className="text-gray-500">Remarks:</span> {audit.suspicionRemarks}</p>}
            <p><span className="text-gray-500">Report file:</span> {uploadedFile?.originalName || <span className="text-amber-700">No file attached</span>}</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={saving}>Go back</Button>
          <Button onClick={submit} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Lock className="mr-2 h-4 w-4" />}Submit &amp; lock</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
