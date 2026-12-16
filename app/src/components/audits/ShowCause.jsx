'use client';
// "Send to Show Cause": forwards a submitted audit's hospital to the Show Cause application.
// Used on the admin audit page and in the Reports side panel; the server applies the same rules.
import { useState } from 'react';
import { api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { Send } from 'lucide-react';

// Any submitted audit (both types), once.
export const canSendShowCause = (audit) => !!audit && audit.status === 'SUBMITTED' && !audit.showCause?.recordId;

const istDay = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const submittedDay = (audit) => {
  const entry = [...(audit.statusHistory || [])].reverse().find((item) => item.status === 'SUBMITTED');
  return istDay(entry?.changedAt || Date.now());
};
const defaultRemarks = (audit) => {
  const verdict = audit.isSuspicious === true ? 'Suspicious' : audit.isSuspicious === false ? 'Genuine' : 'Assessment not recorded';
  return [`AMS audit ${audit.auditNumber}: ${verdict}.`, audit.suspicionRemarks].filter(Boolean).join(' ');
};

export function ShowCauseButton({ onClick, size = 'sm' }) {
  return <Button size={size} onClick={onClick}><Send className="w-4 h-4 mr-2" />Send to Show Cause</Button>;
}

// One line saying when and how the audit went to Show Cause.
export function ShowCauseSummary({ showCause }) {
  if (!showCause?.recordId) return null;
  return (
    <>
      Letter <strong>{showCause.letterNumber}</strong> dated {formatDate(showCause.letterDate)} · reply due {showCause.replyDueBy ? formatDate(showCause.replyDueBy) : `in ${showCause.replyDueDays} days`} · sent {formatDateTime(showCause.sentAt)}{showCause.sentBy?.name ? ` by ${showCause.sentBy.name}` : ''}
    </>
  );
}

export function ShowCauseBanner({ audit }) {
  if (!audit?.showCause?.recordId) return null;
  return (
    <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
      <p className="font-semibold">Sent to Show Cause</p>
      <p className="mt-1"><ShowCauseSummary showCause={audit.showCause} /></p>
      <p className="mt-0.5 text-xs text-blue-700">Show Cause record ID: {audit.showCause.recordId}</p>
    </div>
  );
}

/** The form, in a dialog. The fields start fresh each time it opens. */
export function ShowCauseDialog({ audit, open, onClose, onSent, aboveDrawer = false }) {
  const [sending, setSending] = useState(false);
  const close = () => { if (!sending) onClose(); };
  const layer = aboveDrawer ? 'z-[70]' : undefined;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className={`max-w-lg ${layer || ''}`} overlayClassName={layer}>
        <DialogHeader><DialogTitle>Send to Show Cause</DialogTitle></DialogHeader>
        {open && audit && <ShowCauseForm audit={audit} sending={sending} setSending={setSending} onCancel={close} onClose={onClose} onSent={onSent} />}
      </DialogContent>
    </Dialog>
  );
}

const initialForm = (audit) => ({ letterNumber: '', letterDate: istDay(Date.now()), replyDueDays: '7', complaintDate: submittedDay(audit), remarks: defaultRemarks(audit) });

function ShowCauseForm({ audit, sending, setSending, onCancel, onClose, onSent }) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => initialForm(audit));
  const send = async () => {
    if (!form.letterNumber.trim()) { toast({ title: 'Enter the letter number', variant: 'destructive' }); return; }
    setSending(true);
    try {
      const res = await api.post(`/v1/audits/${audit._id || audit.id}/show-cause`, { ...form, letterNumber: form.letterNumber.trim(), replyDueDays: Number(form.replyDueDays) });
      toast({ title: res?.message || 'Sent to Show Cause' });
      onClose();
      await onSent?.(res?.showCause);
    } catch (err) {
      toast({ title: 'Could not send to Show Cause', description: err.message, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };
  return (
    <>
      <div className="space-y-3">
        <p className="text-sm text-gray-600"><strong>{audit.hospital?.facilityName}</strong> ({audit.hospital?.facilityId}, {audit.hospital?.district}) will be sent to the Show Cause application as a new case from <strong>AMS audit {audit.auditNumber}</strong> ({audit.auditType}). This can be done once per audit.</p>
        <div>
          <Label htmlFor="sc-letter">Letter number *</Label>
          <Input id="sc-letter" value={form.letterNumber} onChange={(e) => setForm({ ...form, letterNumber: e.target.value })} placeholder="e.g. SHA/SC/2026/1003" autoFocus />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div><Label htmlFor="sc-date">Letter date</Label><Input id="sc-date" type="date" value={form.letterDate} onChange={(e) => setForm({ ...form, letterDate: e.target.value })} /></div>
          <div><Label htmlFor="sc-days">Reply due (days)</Label><Input id="sc-days" type="number" min="1" max="90" value={form.replyDueDays} onChange={(e) => setForm({ ...form, replyDueDays: e.target.value })} /></div>
          <div><Label htmlFor="sc-cdate">Complaint date</Label><Input id="sc-cdate" type="date" value={form.complaintDate} onChange={(e) => setForm({ ...form, complaintDate: e.target.value })} /></div>
        </div>
        <div>
          <Label htmlFor="sc-remarks">Remarks</Label>
          <Textarea id="sc-remarks" rows={4} maxLength={2000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
        </div>
        <p className="text-xs text-gray-500">Complaint source is sent as “AMS audit”.</p>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={sending}>Back</Button>
        <Button onClick={send} disabled={sending}><Send className="w-4 h-4 mr-2" />{sending ? 'Sending…' : 'Send'}</Button>
      </DialogFooter>
    </>
  );
}
