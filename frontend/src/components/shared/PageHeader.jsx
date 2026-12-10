// Page title + description on the left, action buttons top-aligned on the right.
// On narrow screens the actions wrap below the title (see .page-head in globals.css).
export function PageHeader({ title, description, children }) {
  return (
    <div className="stage-head page-head" style={{ marginBottom: 30 }}>
      <div style={{ minWidth: 0, flex: '1 1 320px' }}>
        <h1 style={{ fontSize: 28, margin: '0 0 4px', color: 'var(--ink)', overflowWrap: 'anywhere' }}>{title}</h1>
        {description && (
          <p style={{ fontSize: 14, color: 'var(--ink-soft)', margin: 0, lineHeight: 1.55 }}>{description}</p>
        )}
      </div>
      {children && <div className="page-head-actions">{children}</div>}
    </div>
  );
}
