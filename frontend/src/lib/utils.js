import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function formatDate(date) {
  if (!date) return '-';
  return new Date(date).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(date) {
  if (!date) return '-';
  return new Date(date).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Compact date for tables: "10 Dec 2026" (India time). Pages show the time on a second line if needed.
export function formatDateShort(date) {
  if (!date) return '-';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

// Time only, e.g. "02:50 pm" (India time), for the second line under formatDateShort.
export function formatTimeShort(date) {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

// Human labels for status codes, used by StatusBadge and anywhere a status is shown as text.
export const STATUS_LABELS = {
  PLANNED: 'Not assigned',
  UNASSIGNED: 'Not assigned',
  ASSIGNED: 'Assigned',
  AWAITING_ACKNOWLEDGEMENT: 'Awaiting acceptance',
  ACCEPTED: 'Accepted',
  SCHEDULED: 'Accepted',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Ready to submit',
  SUBMITTED: 'Submitted',
  ON_HOLD: 'On hold',
  CANCELLED: 'Cancelled',
  PENDING: 'Pending',
  REASSIGNED: 'Reassigned',
  REASSIGNMENT_REQUESTED: 'Reassignment requested',
  REPORT_SUBMITTED: 'Report submitted',
  overdue: 'Overdue',
};

export function statusLabel(status) {
  if (!status) return '';
  if (STATUS_LABELS[status]) return STATUS_LABELS[status];
  const words = String(status).replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const STATUS_COLORS = {
  PLANNED: 'bg-gray-100 text-gray-700',
  UNASSIGNED: 'bg-yellow-100 text-yellow-700',
  ASSIGNED: 'bg-blue-100 text-blue-700',
  AWAITING_ACKNOWLEDGEMENT: 'bg-orange-100 text-orange-700',
  ACCEPTED: 'bg-cyan-100 text-cyan-700',
  SCHEDULED: 'bg-indigo-100 text-indigo-700',
  IN_PROGRESS: 'bg-purple-100 text-purple-700',
  COMPLETED: 'bg-teal-100 text-teal-700',
  SUBMITTED: 'bg-green-100 text-green-700',
  ON_HOLD: 'bg-gray-100 text-gray-500',
  CANCELLED: 'bg-red-100 text-red-700',
  PENDING: 'bg-yellow-100 text-yellow-700',
  REASSIGNMENT_REQUESTED: 'bg-orange-100 text-orange-700',
  REASSIGNED: 'bg-gray-100 text-gray-600',
};

export const PRIORITY_COLORS = {
  Low: 'bg-gray-100 text-gray-600',
  Normal: 'bg-blue-100 text-blue-600',
  High: 'bg-orange-100 text-orange-600',
  Critical: 'bg-red-100 text-red-600',
};

// The two kinds of audit AO BSSS runs. Keep in step with AUDIT_TYPES in backend/src/models/Audit.js.
export const AUDIT_TYPES = ['Beneficiary Live Audit', 'Hospital Audit'];
