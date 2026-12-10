import { statusLabel } from '@/lib/utils';

// Coloured dot + readable label. The class keeps the raw status so the colours in globals.css still apply.
export function StatusBadge({ status }) {
  if (!status) return null;
  return (
    <span className={`status-dot ${status}`} title={status}>
      <span className="sw" />
      {statusLabel(status)}
    </span>
  );
}
