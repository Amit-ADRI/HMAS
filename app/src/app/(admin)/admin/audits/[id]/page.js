'use client';
import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { formatDate, formatDateTime } from '@/lib/utils';
import { ArrowLeft, Building2, UserCheck, List, FileText, Clock, Activity, Download, PauseCircle, PlayCircle, XCircle, Send } from 'lucide-react';

// Same rules as the server (auditController hold/resume/cancel).
const HOLDABLE = ['PLANNED', 'UNASSIGNED', 'ASSIGNED', 'AWAITING_ACKNOWLEDGEMENT', 'ACCEPTED', 'SCHEDULED'];
const NON_CANCELLABLE = ['CANCELLED', 'SUBMITTED'];
const ACTIONS = {
  hold: { title: 'Put audit on hold', verb: 'Put on hold', busy: 'Putting on hold…', minReason: 1, help: 'The team cannot accept or start the audit until it is resumed.' },
  cancel: { title: 'Cancel audit', verb: 'Cancel audit', busy: 'Cancelling…', minReason: 10, help: 'This cannot be undone. The team is notified and the audit no longer counts toward the hospital\'s yearly limit.' },
};

// Same rules as the server (showCauseController): submitted Hospital Audits, sent once.
const canSendShowCause = (audit) => audit.auditType === 'Hospital Audit' && audit.status === 'SUBMITTED' && !audit.showCause?.recordId;
const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const submittedDay = (audit) => {
  const entry = [...(audit.statusHistory || [])].reverse().find((item) => item.status === 'SUBMITTED');
  return entry?.changedAt ? new Date(entry.changedAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : todayIst();
};
const defaultRemarks = (audit) => {
  const verdict = audit.isSuspicious === true ? 'Suspicious' : audit.isSuspicious === false ? 'Genuine' : 'Assessment not recorded';
  return [`AMS audit ${audit.auditNumber}: ${verdict}.`, audit.suspicionRemarks].filter(Boolean).join(' ');
};

function InfoRow({ label, value }) {
  return (
    <div className="flex gap-2 py-1.5 border-b border-gray-50 last:border-0">
      <span className="text-sm text-gray-500 w-40 flex-shrink-0">{label}:</span>
      <span className="text-sm font-medium text-gray-900">{value || '-'}</span>
    </div>
  );
}

export default function AuditDetailPage() {
  const { id } = useParams();
  const [audit, setAudit] = useState(null);
  const [assignment, setAssignment] = useState(null);
  const [findings, setFindings] = useState([]);
  const [evidence, setEvidence] = useState([]);
  const [checklist, setChecklist] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [action, setAction] = useState(null); // 'hold' | 'cancel'
  const [reason, setReason] = useState('');
  const [acting, setActing] = useState(false);
  const [scForm, setScForm] = useState(null); // Send to Show Cause form; null when closed
  const [scSending, setScSending] = useState(false);
  const { toast } = useToast();
  const downloadEvidence = async (item) => {
    try {
      const blob = await api.download(`/v1/audits/${id}/evidence/${item._id || item.id}/download`);
      const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = item.originalName || 'evidence'; link.click(); URL.revokeObjectURL(url);
    } catch (err) { setError(err.message); }
  };

  const downloadFile = async (path, filename) => {
    try {
      const blob = await api.download(path);
      const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename || 'report'; link.click(); URL.revokeObjectURL(url);
    } catch (err) { setError(err.message); }
  };

  const fetchData = useCallback(async () => {
      try {
        const [aRes, tRes] = await Promise.all([
          api.get(`/v1/audits/${id}`),
          api.get(`/v1/audits/${id}/timeline`).catch(() => ({ data: [] })),
        ]);
        setAudit({ ...aRes.audit, report: aRes.report || null });
        setAssignment(aRes.assignment ? { ...aRes.assignment, schedule: aRes.schedule || null } : null);
        setFindings(aRes.findings || []);
        setEvidence(aRes.evidence || []);
        setChecklist(aRes.checklist || null);
        setTimeline(tRes.timeline || []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const closeAction = () => { setAction(null); setReason(''); };
  const runAction = async (kind, body) => {
    setActing(true);
    try {
      const res = await api.post(`/v1/audits/${id}/${kind}`, body);
      toast({ title: res?.message || 'Done' });
      closeAction();
      await fetchData();
    } catch (err) {
      toast({ title: 'Action failed', description: err.message, variant: 'destructive' });
    } finally {
      setActing(false);
    }
  };
  const confirmAction = () => {
    const rule = ACTIONS[action];
    if (reason.trim().length < rule.minReason) {
      toast({ title: rule.minReason > 1 ? `Enter a reason of at least ${rule.minReason} characters` : 'Enter a reason', variant: 'destructive' });
      return;
    }
    runAction(action, { reason: reason.trim() });
  };

  const openShowCause = () => setScForm({ letterNumber: '', letterDate: todayIst(), replyDueDays: '7', complaintDate: submittedDay(audit), remarks: defaultRemarks(audit) });
  const sendShowCause = async () => {
    if (!scForm.letterNumber.trim()) { toast({ title: 'Enter the letter number', variant: 'destructive' }); return; }
    setScSending(true);
    try {
      const res = await api.post(`/v1/audits/${id}/show-cause`, { ...scForm, letterNumber: scForm.letterNumber.trim(), replyDueDays: Number(scForm.replyDueDays) });
      toast({ title: res?.message || 'Sent to Show Cause' });
      setScForm(null);
      await fetchData();
    } catch (err) {
      toast({ title: 'Could not send to Show Cause', description: err.message, variant: 'destructive' });
    } finally {
      setScSending(false);
    }
  };

  if (loading) return <LoadingSpinner fullPage />;
  if (error) return <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-red-700">{error}</div>;
  if (!audit) return <EmptyState title="Audit not found" />;

  const currentAssignment = assignment;
  const startedEvent = [...timeline].reverse().find((event) => event.action === 'AUDIT_STARTED');
  const startedAt = startedEvent?.details?.startedAt || startedEvent?.timestamp;

  return (
    <div>
      <PageHeader
        title={`Audit: ${audit.auditNumber || id}`}
        description={audit.hospital?.facilityName}
      >
        <Link href="/admin/audits">
          <Button variant="outline" size="sm"><ArrowLeft className="w-4 h-4 mr-2" />Back</Button>
        </Link>
      </PageHeader>

      {/* Status bar */}
      <div className="flex items-center gap-4 mb-6 p-4 bg-white rounded-lg border border-gray-200">
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-500">Status:</span>
          <StatusBadge status={audit.status} />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-500">Target assigned:</span>
          <span className="text-sm font-medium">{formatDate(audit.targetDate)}</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {['PLANNED', 'UNASSIGNED'].includes(audit.status) && (
            <Link href={`/admin/assignments/create?auditId=${id}`}>
              <Button size="sm"><UserCheck className="w-4 h-4 mr-2" />Assign Team</Button>
            </Link>
          )}
          {canSendShowCause(audit) && (
            <Button size="sm" onClick={openShowCause}><Send className="w-4 h-4 mr-2" />Send to Show Cause</Button>
          )}
          {audit.status === 'ON_HOLD' && (
            <Button size="sm" onClick={() => runAction('resume')} disabled={acting}><PlayCircle className="w-4 h-4 mr-2" />{acting ? 'Resuming…' : 'Resume'}</Button>
          )}
          {HOLDABLE.includes(audit.status) && (
            <Button size="sm" variant="outline" onClick={() => setAction('hold')}><PauseCircle className="w-4 h-4 mr-2" />Put on hold</Button>
          )}
          {!NON_CANCELLABLE.includes(audit.status) && (
            <Button size="sm" variant="destructive" onClick={() => setAction('cancel')}><XCircle className="w-4 h-4 mr-2" />Cancel audit</Button>
          )}
        </div>
      </div>

      {audit.showCause?.recordId && (
        <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          <p className="font-semibold">Sent to Show Cause</p>
          <p className="mt-1">Letter <strong>{audit.showCause.letterNumber}</strong> dated {formatDate(audit.showCause.letterDate)} · reply due {audit.showCause.replyDueBy ? formatDate(audit.showCause.replyDueBy) : `in ${audit.showCause.replyDueDays} days`} · sent {formatDateTime(audit.showCause.sentAt)}{audit.showCause.sentBy?.name ? ` by ${audit.showCause.sentBy.name}` : ''}</p>
          <p className="mt-0.5 text-xs text-blue-700">Show Cause record ID: {audit.showCause.recordId}</p>
        </div>
      )}

      <Tabs defaultValue="details">
        <TabsList className="mb-6">
          <TabsTrigger value="details"><Building2 className="w-4 h-4 mr-2" />Details</TabsTrigger>
          <TabsTrigger value="assignment"><UserCheck className="w-4 h-4 mr-2" />Assignment</TabsTrigger>
          <TabsTrigger value="report"><FileText className="w-4 h-4 mr-2" />Report</TabsTrigger>
          <TabsTrigger value="timeline"><Clock className="w-4 h-4 mr-2" />Timeline</TabsTrigger>
        </TabsList>

        <TabsContent value="details">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 [&>*]:!mb-0">
            <Card>
              <CardHeader><CardTitle className="text-base">Audit Information</CardTitle></CardHeader>
              <CardContent>
                <InfoRow label="Audit Number" value={audit.auditNumber} />
                <InfoRow label="Audit Type" value={audit.auditType} />
                <InfoRow label="Status" value={<StatusBadge status={audit.status} />} />
                <InfoRow label="Target Assigned" value={formatDate(audit.targetDate)} />
                <InfoRow label="Reason" value={audit.reason} />
                <InfoRow label="Instructions" value={audit.instructions} />
                <InfoRow label="Created By" value={audit.createdBy?.name || (audit.source === 'API' ? 'External API' : undefined)} />
                {audit.source === 'API' && <InfoRow label="Source" value={audit.externalRef ? `Received via API · ref ${audit.externalRef}` : 'Received via API'} />}
                <InfoRow label="Created At" value={formatDateTime(audit.createdAt)} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">Hospital Information</CardTitle></CardHeader>
              <CardContent>
                {audit.hospital ? (
                  <>
                    <InfoRow label="Name" value={audit.hospital.facilityName} />
                    <InfoRow label="Facility ID" value={audit.hospital.facilityId} />
                    <InfoRow label="District" value={audit.hospital.district} />
                    <InfoRow label="Hospital Type" value={audit.hospital.hospitalType} />
                    <InfoRow label="Beds" value={audit.hospital.totalBedStrength} />
                    <InfoRow label="Nodal Officer" value={audit.hospital.nodalOfficerName} />
                    <InfoRow label="Phone" value={audit.hospital.nodalOfficerNumber} />
                  </>
                ) : <p className="text-sm text-gray-400">Hospital data not available</p>}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="assignment">
          {currentAssignment ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 [&>*]:!mb-0">
              <Card>
                <CardHeader><CardTitle className="text-base">Assignment Details</CardTitle></CardHeader>
                <CardContent>
                  <InfoRow label="Assignment ID" value={currentAssignment.assignmentId || currentAssignment._id || currentAssignment.id} />
                  <InfoRow label="Acceptance" value={<StatusBadge status={currentAssignment.status} />} />
                  <InfoRow label="Audit Status" value={<StatusBadge status={audit.status} />} />
                  <InfoRow label="Assigned Date" value={formatDateTime(currentAssignment.assignedAt)} />
                  <InfoRow label="Ack. Deadline" value={formatDateTime(currentAssignment.acknowledgementDeadline)} />
                  <InfoRow label="Acknowledged At" value={formatDateTime(currentAssignment.acknowledgedAt)} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Team</CardTitle></CardHeader>
                <CardContent>
                  <InfoRow label="Team" value={currentAssignment.team?.teamName} />
                  <InfoRow label="Team Lead" value={currentAssignment.team?.teamLead?.name || currentAssignment.acknowledgedBy?.name || currentAssignment.team?.teamLeadEmail} />
                  <InfoRow label="Accepted At" value={currentAssignment.acknowledgedAt ? formatDateTime(currentAssignment.acknowledgedAt) : 'Not accepted yet'} />
                  <InfoRow label="Audit Started At" value={startedAt ? formatDateTime(startedAt) : 'Not started'} />
                </CardContent>
              </Card>
            </div>
          ) : (
            <EmptyState
              title="No assignment yet"
              description="This audit has not been assigned to a team"
              action={
                <Link href={`/admin/assignments/create?auditId=${id}`}>
                  <Button size="sm"><UserCheck className="w-4 h-4 mr-2" />Assign Team</Button>
                </Link>
              }
            />
          )}
        </TabsContent>

        <TabsContent value="checklist">
          {!checklist ? <EmptyState title="Checklist not started" description="The checklist will appear once the audit team opens it." /> : (
            <div className="space-y-4">{(checklist.template?.sections || []).map((section) => <Card key={section.sectionId}><CardHeader><CardTitle className="text-base">{section.title}</CardTitle></CardHeader><CardContent className="space-y-3">{(section.questions || []).map((question) => { const response = (checklist.responses || []).find((item) => item.questionId === question.questionId); return <div key={question.questionId} className="border-b pb-3 last:border-0"><p className="text-sm font-medium">{question.text}</p><p className="mt-1 text-sm text-indigo-700">{response?.responseValue ?? 'Not answered'}</p>{response?.remarks && <p className="mt-1 text-xs text-gray-500"><strong>Remarks:</strong> {response.remarks}</p>}</div>; })}</CardContent></Card>)}</div>
          )}
        </TabsContent>

        <TabsContent value="findings">
          {findings.length === 0 ? (
            <EmptyState title="No findings" description="Findings will appear here once the audit team records them" />
          ) : (
            <div className="space-y-4">
              {findings.map((f, i) => (
                <Card key={i}>
                  <CardContent className="pt-4">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-xs font-medium text-gray-500">#{i + 1}</span>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            f.severity === 'Critical' ? 'bg-red-100 text-red-700' :
                            f.severity === 'High' ? 'bg-orange-100 text-orange-700' :
                            'bg-yellow-100 text-yellow-700'
                          }`}>{f.severity}</span>
                          <span className="text-xs text-gray-500">{f.category}</span>
                        </div>
                        <p className="text-sm font-medium text-gray-900 mb-1">{f.observation}</p>
                        {f.recommendation && <p className="text-xs text-gray-600"><strong>Recommendation:</strong> {f.recommendation}</p>}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="report">
          {audit.report ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CardTitle className="text-base">Audit Report</CardTitle>
                  <div className="flex gap-2">
                    {audit.report.uploadedFile?.filename && (
                      <Button size="sm" variant="outline" onClick={() => downloadFile(`/v1/reports/${id}/download-file`, audit.report.uploadedFile.originalName)}>
                        <Download className="w-4 h-4 mr-2" />Report file
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => downloadFile(`/v1/reports/${id}/pdf`, `${audit.auditNumber}.pdf`)}>
                      <FileText className="w-4 h-4 mr-2" />PDF summary
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {audit.status === 'SUBMITTED' ? (
                  <div className="mb-4 rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">Final report — submitted by the team and locked. No review step applies.</div>
                ) : (
                  <div className="mb-4 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Draft — the team has completed the audit but has not submitted the final report yet.</div>
                )}
                <InfoRow label="Report Status" value={audit.report.currentStatus === 'SUBMITTED' ? 'Submitted (final)' : 'Draft'} />
                <InfoRow label="Submitted At" value={formatDateTime(audit.report.submittedAt || audit.report.versions?.[audit.report.currentVersion - 1]?.submittedAt)} />
                <InfoRow label="Submitted By" value={audit.report.submittedBy?.name || audit.report.versions?.[audit.report.currentVersion - 1]?.submittedBy?.name} />
                <InfoRow label="Assessment" value={audit.isSuspicious === true ? <span className="text-red-700">Suspicious</span> : audit.isSuspicious === false ? <span className="text-green-700">Genuine</span> : 'Not recorded'} />
                <InfoRow label="Assessment Remarks" value={audit.suspicionRemarks} />
                <InfoRow label="Report File" value={audit.report.uploadedFile?.originalName} />
              </CardContent>
            </Card>
          ) : (
            <EmptyState title="No report yet" description="The report will be available after the audit is submitted" />
          )}
        </TabsContent>

        <TabsContent value="timeline">
          {timeline.length === 0 ? (
            <EmptyState title="No timeline events" description="Activity timeline will appear here" />
          ) : (
            <Card>
              <CardContent className="pt-6">
                <div className="relative">
                  <div className="absolute left-4 top-0 bottom-0 w-px bg-gray-200" />
                  <div className="space-y-6">
                    {timeline.map((event, i) => (
                      <div key={i} className="relative pl-10">
                        <div className="absolute left-2.5 top-1 w-3 h-3 bg-primary rounded-full border-2 border-white" />
                        <div className="bg-gray-50 rounded-lg p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-gray-900">{event.action}</p>
                              {event.description && <p className="text-xs text-gray-500 mt-0.5">{event.description}</p>}
                              {event.fromStatus && (
                                <div className="flex items-center gap-2 mt-2">
                                  <StatusBadge status={event.fromStatus} />
                                  <span className="text-xs text-gray-400">→</span>
                                  <StatusBadge status={event.toStatus} />
                                </div>
                              )}
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="text-xs text-gray-500">{formatDateTime(event.timestamp)}</p>
                              <p className="text-xs font-medium text-gray-700 mt-0.5">{event.performedBy?.name || 'System'}</p>
                              {event.performedByRole && <p className="text-xs text-gray-400">{event.performedByRole}</p>}
                              {event.details && <p className="mt-1 text-xs text-gray-500">{Object.entries(event.details).map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' · ')}</p>}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
      <Dialog open={!!action} onOpenChange={(open) => !open && closeAction()}>
        <DialogContent>
          <DialogHeader><DialogTitle>{ACTIONS[action]?.title}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-gray-600"><strong>{audit.auditNumber}</strong> — {audit.hospital?.facilityName}. {ACTIONS[action]?.help}</p>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={action === 'cancel' ? 'Reason for cancelling (at least 10 characters)' : 'Reason for the hold'} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeAction}>Back</Button>
            <Button variant={action === 'cancel' ? 'destructive' : 'default'} onClick={confirmAction} disabled={acting}>{acting ? ACTIONS[action]?.busy : ACTIONS[action]?.verb}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!scForm} onOpenChange={(open) => !open && !scSending && setScForm(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Send to Show Cause</DialogTitle></DialogHeader>
          {scForm && (
            <div className="space-y-3">
              <p className="text-sm text-gray-600"><strong>{audit.hospital?.facilityName}</strong> ({audit.hospital?.facilityId}, {audit.hospital?.district}) will be sent to the Show Cause application as a new case from <strong>AMS audit {audit.auditNumber}</strong>. This can be done once per audit.</p>
              <div>
                <Label htmlFor="sc-letter">Letter number *</Label>
                <Input id="sc-letter" value={scForm.letterNumber} onChange={(e) => setScForm({ ...scForm, letterNumber: e.target.value })} placeholder="e.g. SHA/SC/2026/1003" autoFocus />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div><Label htmlFor="sc-date">Letter date</Label><Input id="sc-date" type="date" value={scForm.letterDate} onChange={(e) => setScForm({ ...scForm, letterDate: e.target.value })} /></div>
                <div><Label htmlFor="sc-days">Reply due (days)</Label><Input id="sc-days" type="number" min="1" max="90" value={scForm.replyDueDays} onChange={(e) => setScForm({ ...scForm, replyDueDays: e.target.value })} /></div>
                <div><Label htmlFor="sc-cdate">Complaint date</Label><Input id="sc-cdate" type="date" value={scForm.complaintDate} onChange={(e) => setScForm({ ...scForm, complaintDate: e.target.value })} /></div>
              </div>
              <div>
                <Label htmlFor="sc-remarks">Remarks</Label>
                <Textarea id="sc-remarks" rows={4} maxLength={2000} value={scForm.remarks} onChange={(e) => setScForm({ ...scForm, remarks: e.target.value })} />
              </div>
              <p className="text-xs text-gray-500">Complaint source is sent as “AMS audit”.</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setScForm(null)} disabled={scSending}>Back</Button>
            <Button onClick={sendShowCause} disabled={scSending}><Send className="w-4 h-4 mr-2" />{scSending ? 'Sending…' : 'Send'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
