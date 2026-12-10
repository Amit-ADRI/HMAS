'use client';
import { useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { formatDate, formatDateTime } from '@/lib/utils';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { ArrowLeft, CheckCircle, Play, Loader2, Printer, Download } from 'lucide-react';

function InfoRow({ label, value }) {
  return (
    <div className="flex gap-2 py-1.5 border-b border-gray-50 last:border-0">
      <span className="text-sm text-gray-500 w-32 sm:w-40 flex-shrink-0">{label}:</span>
      <span className="text-sm font-medium text-gray-900">{value || '-'}</span>
    </div>
  );
}

function AcceptanceForm({ assignment, audit, hospital }) {
  const acceptedAt = assignment.acknowledgedAt || [...(assignment.acknowledgementHistory || [])].reverse().find((entry) => entry.action === 'ACCEPTED')?.timestamp;
  // Same sources and fallbacks as the order PDF (backend auditController.downloadAuditOrderPdf).
  const leadName = assignment.acknowledgedBy?.name || assignment.team?.teamLead?.name || assignment.team?.teamLead?.email || 'Team Lead';
  const defaultInstructions = `Conduct the ${audit.auditType === 'Beneficiary Live Audit' ? 'beneficiary live audit' : 'hospital audit'} and submit the suspicious/not-suspicious assessment by the end of the day.`;

  return (
    <section className="print-document rounded-lg border-2 border-slate-700 bg-white p-6 text-sm text-slate-900">
      <div className="mb-5 flex items-start justify-between border-b-2 border-slate-700 pb-4">
        <div>
          <p className="text-lg font-bold tracking-wide">AO BSSS</p>
          <p className="text-xs text-slate-600">Audit Management System</p>
        </div>
        <div className="text-right text-xs">
          <p className="font-semibold">FORM: AUDIT ASSIGNMENT ACCEPTANCE</p>
          <p>Assignment No.: {assignment.assignmentId || '-'}</p>
        </div>
      </div>

      <h2 className="mb-4 text-center text-base font-bold uppercase">Audit Assignment Acceptance Form</h2>
      <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
        <InfoRow label="Audit number" value={audit.auditNumber} />
        <InfoRow label="Target assigned" value={formatDate(audit.targetDate)} />
        <InfoRow label="Audit type" value={audit.auditType} />
        <InfoRow label="Hospital" value={hospital.facilityName} />
        <InfoRow label="Facility ID" value={hospital.facilityId} />
        <InfoRow label="District / State" value={[hospital.district, hospital.state || 'Bihar'].filter(Boolean).join(', ')} />
        <InfoRow label="Hospital address" value={hospital.address} />
        <InfoRow label="Assigned team" value={assignment.team?.teamName} />
        <InfoRow label="Team Lead" value={leadName} />
        <InfoRow label="Assigned on" value={formatDateTime(assignment.assignedAt)} />
        <InfoRow label="Acknowledgement deadline" value={formatDateTime(assignment.acknowledgementDeadline)} />
        <InfoRow label="Expected audit date" value={formatDate(assignment.expectedAuditDate)} />
        <InfoRow label="Issued by" value={assignment.assignedBy?.name || assignment.assignedBy?.email || 'AO BSSS'} />
      </div>
      <div className="mt-4 rounded border border-slate-300 p-3">
        <p className="mb-1 text-xs font-semibold uppercase text-slate-600">Audit purpose / instructions</p>
        <p>{audit.instructions || assignment.instructions || audit.reason || defaultInstructions}</p>
      </div>
      <div className="mt-5 border-t border-slate-300 pt-4">
        <p className="leading-6">I, <strong>{leadName}</strong>, acknowledge receipt of this audit assignment and accept responsibility for conducting and completing the audit in accordance with the instructions above.</p>
        <div className="mt-7 grid grid-cols-2 gap-8 text-xs">
          <div className="border-t border-slate-500 pt-1">Acknowledgement: {acceptedAt ? formatDateTime(acceptedAt) : 'Pending acceptance'}</div>
          <div className="border-t border-slate-500 pt-1">System-generated acceptance record</div>
        </div>
      </div>
    </section>
  );
}

export default function AssignmentDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { toast } = useToast();

  const [assignment, setAssignment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Dialog states
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Only the first load shows the full-page spinner; background refreshes update in place
  // so an open dialog or a half-filled form is not thrown away.
  const loadedOnce = useRef(false);
  const fetchAssignment = useCallback(async () => {
    if (!loadedOnce.current) setLoading(true);
    try {
      const res = await api.get(`/v1/assignments/${id}`);
      setAssignment(res.assignment || res);
      setError('');
      loadedOnce.current = true;
    } catch (err) {
      // A failed background refresh keeps the last good data on screen.
      if (!loadedOnce.current) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useAutoRefresh(fetchAssignment);

  const handleAccept = async () => {
    setSubmitting(true);
    try {
      await api.post(`/v1/assignments/${id}/acknowledge`, {});
      toast({ title: 'Assignment accepted successfully' });
      setAcceptOpen(false);
      fetchAssignment();
    } catch (err) {
      toast({ title: 'Failed to accept assignment', description: err.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartAudit = async () => {
    setSubmitting(true);
    try {
      await api.post(`/v1/assignments/${id}/start-audit`, {});
      toast({ title: 'Audit started' });
      router.push(`/team/audits/${assignment.audit?._id || assignment.auditId}`);
    } catch (err) {
      toast({ title: 'Failed to start audit', description: err.message, variant: 'destructive' });
      setSubmitting(false);
    }
  };

  const printAcceptanceForm = () => window.print();
  const downloadAuditOrder = async () => {
    try {
      const auditId = assignment?.audit?._id || assignment?.audit?.id;
      const blob = await api.download(`/v1/audits/${auditId}/order-pdf`);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${assignment.audit?.auditNumber || 'audit'}-order.pdf`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      toast({ title: 'Could not download audit order', description: error.message, variant: 'destructive' });
    }
  };

  if (loading) return <LoadingSpinner fullPage />;
  if (error) return <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-red-700">{error}</div>;
  if (!assignment) return <EmptyState title="Assignment not found" />;

  const audit = assignment.audit || {};
  const hospital = audit.hospital || assignment.hospital || {};
  const status = assignment.status;
  // Accept only when the backend will allow it: a new assignment whose audit is not on hold.
  const isPending = status === 'PENDING' && audit.status === 'AWAITING_ACKNOWLEDGEMENT';
  const isOnHold = audit.status === 'ON_HOLD';
  // Accepted (or scheduled before scheduling was removed) and not yet started: the next step is Start.
  const canStart = status === 'ACCEPTED' && ['ACCEPTED', 'SCHEDULED'].includes(audit.status);
  const isStarted = status === 'ACCEPTED' && ['IN_PROGRESS', 'COMPLETED', 'SUBMITTED'].includes(audit.status);

  return (
    <div>
      <PageHeader
        title={`Assignment: ${audit.auditNumber || id}`}
        description={hospital.facilityName}
      >
        <Link href="/team/assignments">
          <Button variant="outline" size="sm"><ArrowLeft className="w-4 h-4 mr-2" />Back</Button>
        </Link>
      </PageHeader>

      {/* Status & Actions */}
      <div className="flex flex-wrap items-center gap-3 mb-6 p-4 bg-[var(--white)] rounded-[3px] border border-[var(--line)]">
        {/* A moved/cancelled assignment shows its own status, not the audit's new one. */}
        <StatusBadge status={['REASSIGNED', 'CANCELLED'].includes(status) ? status : (audit.status || status)} />
        {isOnHold && <span className="text-sm text-amber-700">On hold by the administrator. No action is possible until it is resumed.</span>}
        {status === 'REASSIGNED' && <span className="text-sm text-gray-600">This audit was moved to another team.</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {isPending && (
            <Button size="sm" onClick={() => setAcceptOpen(true)}>
              <CheckCircle className="w-4 h-4 mr-2" />Accept
            </Button>
          )}
          {(canStart || isStarted) && (
            <Button size="sm" variant="outline" onClick={downloadAuditOrder}><Download className="w-4 h-4 mr-2" />Audit Order PDF</Button>
          )}
          {canStart && (
            <Button size="sm" onClick={handleStartAudit} disabled={submitting}>
              {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Play className="w-4 h-4 mr-2" />}
              Start Audit
            </Button>
          )}
          {isStarted && audit.status !== 'SUBMITTED' && (
            <Link href={`/team/audits/${audit._id || audit.id}`}><Button size="sm">Open audit</Button></Link>
          )}
        </div>
      </div>

      {canStart && (
        <div className="mb-6 rounded-[3px] border border-[var(--line)] bg-[#e9f2ee] p-4 text-sm text-[var(--teal-deep)]">
          Next step: press Start Audit when the team begins the audit at the hospital.
        </div>
      )}

      {status === 'ACCEPTED' && (
        <Card className="mb-6">
          <CardHeader className="screen-only flex flex-row items-center justify-between gap-3">
            <CardTitle className="text-base">Accepted Audit Assignment Form</CardTitle>
            <Button variant="outline" size="sm" onClick={printAcceptanceForm}><Printer className="w-4 h-4 mr-2" />Print form</Button>
          </CardHeader>
          <CardContent className="p-4 sm:p-6"><AcceptanceForm assignment={assignment} audit={audit} hospital={hospital} /></CardContent>
        </Card>
      )}

      {/* Hospital on the left; audit and assignment details stacked on the right (no empty gaps). */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Hospital Info */}
        <Card className="!mb-0">
          <CardHeader><CardTitle className="text-base">Hospital Information</CardTitle></CardHeader>
          <CardContent>
            <InfoRow label="Hospital Name" value={hospital.facilityName} />
            <InfoRow label="Facility ID" value={hospital.facilityId} />
            <InfoRow label="District" value={hospital.district} />
            <InfoRow label="State" value={hospital.state} />
            <InfoRow label="Hospital Type" value={hospital.hospitalType} />
            <InfoRow label="Beds" value={hospital.totalBedStrength} />
            <InfoRow label="Nodal Officer" value={hospital.nodalOfficerName} />
            <InfoRow label="Phone" value={hospital.nodalOfficerNumber} />
            <InfoRow label="Address" value={hospital.address} />
          </CardContent>
        </Card>

        <div className="space-y-6">
        {/* Audit Info */}
        <Card className="!mb-0">
          <CardHeader><CardTitle className="text-base">Audit Information</CardTitle></CardHeader>
          <CardContent>
            <InfoRow label="Audit Number" value={audit.auditNumber} />
            <InfoRow label="Audit Type" value={audit.auditType} />
            <InfoRow label="Target Assigned" value={formatDate(audit.targetDate)} />
            <InfoRow label="Reason" value={audit.reason} />
            <InfoRow label="Instructions" value={audit.instructions} />
          </CardContent>
        </Card>

        {/* Assignment Info */}
        <Card className="!mb-0">
          <CardHeader><CardTitle className="text-base">Assignment Details</CardTitle></CardHeader>
          <CardContent>
            <InfoRow label="Status" value={<StatusBadge status={status} />} />
            <InfoRow label="Assigned At" value={formatDateTime(assignment.assignedAt)} />
            <InfoRow label="Ack. Deadline" value={formatDateTime(assignment.acknowledgementDeadline)} />
            <InfoRow label="Acknowledged At" value={formatDateTime(assignment.acknowledgedAt)} />
          </CardContent>
        </Card>
        </div>
      </div>

      {/* Accept Dialog */}
      <Dialog open={acceptOpen} onOpenChange={setAcceptOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Review and accept audit assignment</DialogTitle></DialogHeader>
          <AcceptanceForm assignment={assignment} audit={audit} hospital={hospital} />
          <p className="text-sm text-gray-600">By accepting, you confirm the acknowledgement shown in this form. A printable copy will be saved on this assignment.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAcceptOpen(false)}>Cancel</Button>
            <Button onClick={handleAccept} disabled={submitting}>
              {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle className="w-4 h-4 mr-2" />}
              Accept Assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


    </div>
  );
}
