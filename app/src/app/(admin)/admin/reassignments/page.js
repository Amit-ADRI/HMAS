'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { LoadingSpinner } from '@/components/shared/LoadingSpinner';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { formatDate } from '@/lib/utils';
import { Eye, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';

// Compact date + time: date on one line, time muted underneath.
function DateCell({ value }) {
  if (!value) return <span className="text-gray-400">-</span>;
  const d = new Date(value);
  return (
    <div className="whitespace-nowrap leading-tight">
      <div>{formatDate(d)}</div>
      <div className="text-xs text-gray-500">{d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
    </div>
  );
}

// Only the admin reassigns audits. Team leads cannot request it.
// "Reassign" lists audits that can still move (new or accepted, not yet started);
// "History" lists every reassignment already made.
const VIEWS = {
  active: { status: 'PENDING,ACCEPTED,REASSIGNMENT_REQUESTED', auditStatus: 'AWAITING_ACKNOWLEDGEMENT,ACCEPTED,SCHEDULED', empty: 'No audits can be reassigned right now', emptyDetail: 'Only audits that are new or accepted (not yet started) can move to another team.' },
  history: { status: 'REASSIGNED', empty: 'No reassignments yet', emptyDetail: 'Audits you move to another team will be listed here.' },
};

export default function ReassignmentsPage() {
  const [view, setView] = useState('active');
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [teams, setTeams] = useState([]);
  const [reassigning, setReassigning] = useState(null);
  const [newTeamId, setNewTeamId] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const limit = 20;

  const fetchAssignments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page, limit, status: VIEWS[view].status });
      // Same rule the server applies: an audit that has started, is on hold or is closed cannot move.
      if (VIEWS[view].auditStatus) params.set('auditStatus', VIEWS[view].auditStatus);
      const res = await api.get(`/v1/assignments?${params}`);
      setAssignments(res.assignments || []);
      setTotalPages(res.pages || 1);
      setTotal(res.total || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, view]);

  useEffect(() => { fetchAssignments(); }, [fetchAssignments]);
  useEffect(() => { api.get('/v1/teams?isActive=true&limit=100').then((res) => setTeams(res.teams || [])).catch(() => {}); }, []);

  const closeDialog = () => { setReassigning(null); setNewTeamId(''); setReason(''); };

  const reassign = async () => {
    if (!newTeamId || reason.trim().length < 10) {
      toast({ title: 'Choose a team and enter a reason of at least 10 characters', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      await api.post(`/v1/assignments/${reassigning._id || reassigning.id}/reassign`, { newTeamId, reason });
      toast({ title: 'Audit reassigned', description: 'The new team lead has been notified and must accept it.' });
      closeDialog();
      fetchAssignments();
    } catch (err) {
      toast({ title: 'Reassignment failed', description: err.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const targetTeams = teams.filter((team) => (team._id || team.id) !== (reassigning?.team?._id || reassigning?.team?.id) && ['Available', 'Partially Available'].includes(team.availability));

  return (
    <div>
      <PageHeader title="Reassignments" description="Move an audit to another team. Only administrators can reassign audits." />

      <Tabs value={view} onValueChange={(value) => { setView(value); setPage(1); }} className="mb-4">
        <TabsList>
          <TabsTrigger value="active">Reassign audits</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <LoadingSpinner />
      ) : error ? (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm">{error}</div>
      ) : assignments.length === 0 ? (
        <EmptyState title={VIEWS[view].empty} description={VIEWS[view].emptyDetail} />
      ) : (
        <>
        <p className="mb-2 text-sm text-gray-500">{total} {view === 'active' ? 'audit(s) can be reassigned' : 'reassignment(s)'}</p>
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Audit Number</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Hospital</TableHead>
                {view === 'active' ? (
                  <>
                    <TableHead>Current Team</TableHead>
                    <TableHead>Audit Status</TableHead>
                    <TableHead>Assigned</TableHead>
                    <TableHead>Expected Date</TableHead>
                  </>
                ) : (
                  <>
                    <TableHead>From → To</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>By</TableHead>
                    <TableHead>When</TableHead>
                  </>
                )}
                <TableHead className="w-24">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {assignments.map((a) => {
                const asgId = a._id || a.id;
                const move = (a.reassignmentHistory || [])[a.reassignmentHistory.length - 1];
                return (
                  <TableRow key={asgId}>
                    <TableCell className="font-mono text-xs font-medium whitespace-nowrap">{a.audit?.auditNumber || '-'}</TableCell>
                    <TableCell className="text-sm">{a.audit?.auditType || '-'}</TableCell>
                    <TableCell className="text-sm max-w-[200px] truncate" title={a.hospital?.facilityName}>{a.hospital?.facilityName || '-'}</TableCell>
                    {view === 'active' ? (
                      <>
                        <TableCell className="text-sm whitespace-nowrap">{a.team?.teamName || '-'}</TableCell>
                        <TableCell><StatusBadge status={a.audit?.status || a.status} /></TableCell>
                        <TableCell className="text-sm"><DateCell value={a.assignedAt} /></TableCell>
                        <TableCell className="text-sm whitespace-nowrap">{a.expectedAuditDate ? formatDate(a.expectedAuditDate) : '-'}</TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell className="text-sm">{a.team?.teamName || '-'} → {move?.toTeam?.teamName || '-'}</TableCell>
                        <TableCell className="text-sm max-w-[220px] truncate" title={move?.reason}>{move?.reason || '-'}</TableCell>
                        <TableCell className="text-sm">{move?.approvedBy?.name || '-'}</TableCell>
                        <TableCell className="text-sm"><DateCell value={move?.approvedAt || a.updatedAt} /></TableCell>
                      </>
                    )}
                    <TableCell>
                      <div className="flex gap-1">
                        <Link href={`/admin/audits/${a.audit?._id || a.audit}`}><Button size="icon" variant="ghost" title="View audit"><Eye className="w-3.5 h-3.5" /></Button></Link>
                        {view === 'active' && (
                          <Button size="sm" variant="outline" onClick={() => setReassigning(a)}><RefreshCw className="w-3.5 h-3.5 mr-1" />Reassign</Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
        </>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4">
          <p className="text-sm text-gray-500">Page {page} of {totalPages}</p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPage((p) => p - 1)} disabled={page <= 1}><ChevronLeft className="w-4 h-4" /></Button>
            <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}><ChevronRight className="w-4 h-4" /></Button>
          </div>
        </div>
      )}

      <Dialog open={!!reassigning} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reassign audit</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Move <strong>{reassigning?.audit?.auditNumber}</strong> from <strong>{reassigning?.team?.teamName}</strong> to another team.
              The new team lead gets an email and must accept it.
            </p>
            <div className="space-y-2">
              <Label>New team *</Label>
              <Select value={newTeamId} onValueChange={setNewTeamId}>
                <SelectTrigger><SelectValue placeholder="Select team" /></SelectTrigger>
                <SelectContent>
                  {targetTeams.map((team) => (
                    <SelectItem key={team._id || team.id} value={team._id || team.id}>{team.teamName} — {team.availability}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Reason *</Label>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this reassignment required? (at least 10 characters)" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>Cancel</Button>
            <Button onClick={reassign} disabled={saving}>{saving ? 'Reassigning…' : 'Confirm reassignment'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
