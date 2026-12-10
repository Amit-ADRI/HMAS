'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/utils';
import { AssessmentPill, ReportDetailDrawer } from '@/components/reports/ReportDetailDrawer';
import { ArrowDown, ArrowUp, ArrowUpDown, FileSpreadsheet, Link2, Loader2, Paperclip, Search, X } from 'lucide-react';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const datePresets = () => {
  const today = new Date();
  const daysAgo = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return d; };
  const fyStartYear = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  return [
    { key: 'all', label: 'All time', from: '', to: '' },
    { key: 'today', label: 'Today', from: iso(today), to: iso(today) },
    { key: '7d', label: 'Last 7 days', from: iso(daysAgo(6)), to: iso(today) },
    { key: '30d', label: 'Last 30 days', from: iso(daysAgo(29)), to: iso(today) },
    { key: 'month', label: 'This month', from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) },
    { key: 'fy', label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(2)}`, from: `${fyStartYear}-04-01`, to: iso(today) },
  ];
};

const monthLabel = (key) => { if (!key || !/^\d{4}-\d{2}$/.test(key)) return key || 'Unspecified'; const [y, m] = key.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };
const monthRange = (key) => { const [y, m] = key.split('-').map(Number); return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) }; };
const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);
const turnaround = (days) => (days == null ? '—' : days < 1 ? 'Same day' : `${days} d`);

function SortHeader({ label, field, sortBy, sortOrder, onSort, style }) {
  const active = sortBy === field;
  const Icon = !active ? ArrowUpDown : sortOrder === 'asc' ? ArrowUp : ArrowDown;
  return <th className="sortable" style={style} onClick={() => onSort(field)} aria-sort={active ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: active ? 'var(--ink)' : undefined }}>{label}<Icon size={11} style={{ opacity: active ? 1 : 0.45 }} /></span>
  </th>;
}

function Breakdown({ breakdowns, params, onPick }) {
  const [tab, setTab] = useState('district');
  const tabs = [
    { key: 'district', label: 'District' },
    { key: 'team', label: 'Team' },
    { key: 'month', label: 'Month' },
    ...(breakdowns?.auditType?.some((item) => item.key) ? [{ key: 'auditType', label: 'Audit type' }] : []),
  ];
  const items = breakdowns?.[tab] || [];
  const max = Math.max(...items.map((item) => item.total), 1);
  const isSelected = (item) => {
    if (tab === 'district') return params.get('district') === item.key;
    if (tab === 'team') return params.get('team') === item.key;
    if (tab === 'auditType') return params.get('auditType') === item.key;
    if (tab === 'month') { const r = item.key ? monthRange(item.key) : null; return r && params.get('from') === r.from && params.get('to') === r.to; }
    return false;
  };
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, 8);

  return <div className="rx-panel">
    <div className="rx-panel-head">
      <div><h2>Breakdown</h2><div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 2 }}>Click a row to drill into it</div></div>
      <div className="rx-tabs">{tabs.map((t) => <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => { setTab(t.key); setExpanded(false); }}>{t.label}</button>)}</div>
    </div>
    {items.length === 0 ? <div className="empty-note" style={{ padding: '18px' }}>Nothing to break down for the current filters.</div> : <>
      <div className="rx-bd-row head"><span>{tabs.find((t) => t.key === tab)?.label}</span><span>Suspicious vs genuine</span><span style={{ textAlign: 'right' }}>Reports</span><span style={{ textAlign: 'right' }}>Suspicious</span><span style={{ textAlign: 'right' }}>Susp. %</span><span style={{ textAlign: 'right' }}>Avg turnaround</span></div>
      {visible.map((item) => {
        const unassessed = item.total - item.suspicious - item.genuine;
        return <div key={String(item.key)} className={`rx-bd-row ${isSelected(item) ? 'selected' : ''}`} onClick={() => onPick(tab, item)} title="Filter to this">
          <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tab === 'month' ? monthLabel(item.key) : item.label}</span>
          <div style={{ width: `${Math.max((item.total / max) * 100, 4)}%` }}>
            <div className="rx-bar"><span className="s" style={{ width: `${pct(item.suspicious, item.total)}%` }} /><span className="g" style={{ width: `${pct(item.genuine, item.total)}%` }} />{unassessed > 0 && <span className="u" style={{ width: `${pct(unassessed, item.total)}%` }} />}</div>
          </div>
          <span className="tabnum" style={{ textAlign: 'right', fontWeight: 600 }}>{item.total}</span>
          <span className="tabnum" style={{ textAlign: 'right', color: item.suspicious ? 'var(--rose)' : 'var(--ink-soft)' }}>{item.suspicious}</span>
          <span className="tabnum" style={{ textAlign: 'right', color: 'var(--ink-soft)' }}>{pct(item.suspicious, item.total)}%</span>
          <span className="tabnum" style={{ textAlign: 'right', color: 'var(--ink-soft)' }}>{turnaround(item.avgTurnaround)}</span>
        </div>;
      })}
      {items.length > 8 && <div style={{ padding: '8px 18px' }}><button className="link-btn" onClick={() => setExpanded((v) => !v)} style={{ fontSize: 12.5 }}>{expanded ? 'Show fewer' : `Show all ${items.length}`}</button></div>}
    </>}
  </div>;
}

function ReportsExplorer() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qs = params.toString();

  const [data, setData] = useState(null);
  const [options, setOptions] = useState({ districts: [], teams: [], auditTypes: [], priorities: [], states: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [searchText, setSearchText] = useState(params.get('search') || '');
  const requestId = useRef(0);

  const page = Number(params.get('page')) || 1;
  const limit = Number(params.get('limit')) || 25;
  const sortBy = params.get('sortBy') || 'submittedAt';
  const sortOrder = params.get('sortOrder') || (sortBy === 'submittedAt' ? 'desc' : 'asc');

  const update = useCallback((changes, { keepPage = false } = {}) => {
    const next = new URLSearchParams(params.toString());
    Object.entries(changes).forEach(([key, value]) => { if (value === '' || value == null) next.delete(key); else next.set(key, String(value)); });
    if (!keepPage) next.delete('page');
    const str = next.toString();
    router.replace(str ? `${pathname}?${str}` : pathname, { scroll: false });
  }, [params, pathname, router]);
  const updateRef = useRef(update);
  updateRef.current = update;

  // Debounced free-text search. Uses the latest `update` so filters changed
  // during the debounce window are not overwritten.
  // Every filter lives in the URL, so any view can be bookmarked or shared.
  useEffect(() => {
    const current = params.get('search') || '';
    if (searchText === current) return undefined;
    const timer = setTimeout(() => updateRef.current({ search: searchText.trim() }), 350);
    return () => clearTimeout(timer);
  }, [searchText]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.get('/v1/reports/filters').then((res) => setOptions(res.filters || {})).catch(() => {});
  }, []);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true); setError('');
    api.get(`/v1/reports${qs ? `?${qs}` : ''}`)
      .then((res) => { if (id === requestId.current) { setData(res); setSelectedIndex(-1); } })
      .catch((err) => { if (id === requestId.current) setError(err.message); })
      .finally(() => { if (id === requestId.current) setLoading(false); });
  }, [qs]);

  const rows = data?.rows || [];
  const summary = data?.summary || {};
  const presets = useMemo(datePresets, []);
  const activePreset = presets.find((p) => p.from === (params.get('from') || '') && p.to === (params.get('to') || ''))?.key;
  const teamName = (id) => options.teams?.find((t) => t._id === id)?.teamName || 'Selected team';

  const activeFilters = [
    params.get('search') && { key: 'search', label: `“${params.get('search')}”`, clear: () => { setSearchText(''); update({ search: '' }); } },
    (params.get('from') || params.get('to')) && { key: 'date', label: activePreset && activePreset !== 'all' ? presets.find((p) => p.key === activePreset).label : `${params.get('from') ? formatDate(params.get('from')) : '…'} → ${params.get('to') ? formatDate(params.get('to')) : '…'}`, clear: () => update({ from: '', to: '' }) },
    params.get('district') && { key: 'district', label: `District: ${params.get('district')}`, clear: () => update({ district: '' }) },
    params.get('state') && { key: 'state', label: `State: ${params.get('state')}`, clear: () => update({ state: '' }) },
    params.get('team') && { key: 'team', label: `Team: ${teamName(params.get('team'))}`, clear: () => update({ team: '' }) },
    params.get('assessment') && { key: 'assessment', label: params.get('assessment') === 'suspicious' ? 'Suspicious only' : params.get('assessment') === 'genuine' ? 'Genuine only' : 'Not assessed', clear: () => update({ assessment: '' }) },
    params.get('auditType') && { key: 'auditType', label: `Type: ${params.get('auditType')}`, clear: () => update({ auditType: '' }) },
    params.get('priority') && { key: 'priority', label: `Priority: ${params.get('priority')}`, clear: () => update({ priority: '' }) },
    params.get('hasFile') && { key: 'hasFile', label: params.get('hasFile') === 'yes' ? 'Report file attached' : 'No report file', clear: () => update({ hasFile: '' }) },
  ].filter(Boolean);

  const clearAll = () => { setSearchText(''); router.replace(pathname, { scroll: false }); };

  const onSort = (field) => {
    if (sortBy === field) update({ sortBy: field, sortOrder: sortOrder === 'asc' ? 'desc' : 'asc' });
    else update({ sortBy: field, sortOrder: field === 'submittedAt' || field === 'turnaround' ? 'desc' : 'asc' });
  };

  const onPick = (tab, item) => {
    if (tab === 'district') update({ district: params.get('district') === item.key ? '' : item.key });
    if (tab === 'team') update({ team: params.get('team') === item.key ? '' : item.key });
    if (tab === 'auditType') update({ auditType: params.get('auditType') === item.key ? '' : item.key });
    if (tab === 'month' && item.key) { const r = monthRange(item.key); const same = params.get('from') === r.from && params.get('to') === r.to; update(same ? { from: '', to: '' } : r); }
  };

  const exportExcel = async () => {
    setExporting(true);
    try {
      const exportParams = new URLSearchParams(qs); exportParams.delete('page'); exportParams.delete('limit');
      const blob = await api.download(`/v1/reports/export?${exportParams}`);
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `ams-reports-${iso(new Date())}.xlsx`; link.click(); URL.revokeObjectURL(link.href);
    } catch (err) { setError(err.message); } finally { setExporting(false); }
  };

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard unavailable */ }
  };

  const filtered = activeFilters.length > 0;
  const kpis = [
    { num: summary.total ?? 0, lbl: 'Reports submitted', sub: summary.lastSubmittedAt ? `Latest ${formatDate(summary.lastSubmittedAt)}` : '' },
    { num: summary.suspicious ?? 0, lbl: 'Suspicious', sub: `${pct(summary.suspicious, summary.total)}% of reports`, cls: summary.suspicious ? 'rose' : '', action: () => update({ assessment: params.get('assessment') === 'suspicious' ? '' : 'suspicious' }) },
    { num: summary.genuine ?? 0, lbl: 'Genuine', sub: `${pct(summary.genuine, summary.total)}% of reports`, action: () => update({ assessment: params.get('assessment') === 'genuine' ? '' : 'genuine' }) },
    { num: summary.hospitals ?? 0, lbl: 'Hospitals covered', sub: `${summary.districts ?? 0} district${summary.districts === 1 ? '' : 's'}` },
    { num: summary.teams ?? 0, lbl: 'Teams reporting', sub: summary.withFile != null ? `${summary.withFile} with report file` : '' },
    { num: summary.avgTurnaround == null ? '—' : summary.avgTurnaround < 1 ? '<1' : summary.avgTurnaround, lbl: 'Avg. turnaround (days)', sub: 'Assignment → submission' },
  ];

  const selectedRow = selectedIndex >= 0 ? rows[selectedIndex] : null;

  return <div>
    <PageHeader title="Reports" description="Every final audit report in one place. Search, filter, drill down, open any report in full, and export what you see.">
      <Button size="sm" variant="outline" onClick={copyLink} title="Copy a link to this exact view"><Link2 className="mr-2 h-4 w-4" />{copied ? 'Link copied' : 'Copy view link'}</Button>
      <Button size="sm" onClick={exportExcel} disabled={exporting || !summary.total}>{exporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-2 h-4 w-4" />}Export Excel{summary.total ? ` (${summary.total})` : ''}</Button>
    </PageHeader>

    {/* Filters */}
    <div className="rx-filters">
      <div className="rx-filter-row">
        <div className="rx-search" style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--ink-soft)' }} />
          <input type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search audit no., hospital, facility ID, district, team, lead or remarks" style={{ width: '100%', paddingLeft: 30 }} aria-label="Search reports" />
        </div>
        <select value={params.get('district') || ''} onChange={(e) => update({ district: e.target.value })} aria-label="District">
          <option value="">All districts</option>{(options.districts || []).map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        {(options.states || []).length > 1 && <select value={params.get('state') || ''} onChange={(e) => update({ state: e.target.value })} aria-label="State">
          <option value="">All states</option>{options.states.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>}
        <select value={params.get('team') || ''} onChange={(e) => update({ team: e.target.value })} aria-label="Team">
          <option value="">All teams</option>{(options.teams || []).map((t) => <option key={t._id} value={t._id}>{t.teamName}</option>)}
        </select>
        {(options.auditTypes || []).length > 0 && <select value={params.get('auditType') || ''} onChange={(e) => update({ auditType: e.target.value })} aria-label="Audit type">
          <option value="">All audit types</option>{options.auditTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>}
        {(options.priorities || []).length > 0 && <select value={params.get('priority') || ''} onChange={(e) => update({ priority: e.target.value })} aria-label="Priority">
          <option value="">Any priority</option>{options.priorities.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>}
      </div>
      <div className="rx-filter-row">
        <span className="rx-label">Assessment</span>
        <div className="rx-seg">
          {[['', 'All'], ['suspicious', 'Suspicious'], ['genuine', 'Genuine']].map(([value, label]) => <button key={value || 'all'} className={`${(params.get('assessment') || '') === value ? 'on' : ''} ${value === 'suspicious' ? 'rose' : ''}`} onClick={() => update({ assessment: value })}>{label}</button>)}
        </div>
        <span className="rx-label" style={{ marginLeft: 8 }}>Report file</span>
        <div className="rx-seg">
          {[['', 'Any'], ['yes', 'Attached'], ['no', 'Missing']].map(([value, label]) => <button key={value || 'any'} className={(params.get('hasFile') || '') === value ? 'on' : ''} onClick={() => update({ hasFile: value })}>{label}</button>)}
        </div>
      </div>
      <div className="rx-filter-row">
        <span className="rx-label">Submitted</span>
        {presets.map((p) => <button key={p.key} className={`rx-chip ${activePreset === p.key ? 'on' : ''}`} onClick={() => update({ from: p.from, to: p.to })}>{p.label}</button>)}
        <input type="date" value={params.get('from') || ''} max={params.get('to') || undefined} onChange={(e) => update({ from: e.target.value })} aria-label="Submitted from" />
        <span style={{ fontSize: 12, color: 'var(--ink-soft)' }}>to</span>
        <input type="date" value={params.get('to') || ''} min={params.get('from') || undefined} onChange={(e) => update({ to: e.target.value })} aria-label="Submitted to" />
      </div>
      {filtered && <div className="rx-active">
        <span style={{ fontSize: 12, color: 'var(--ink-soft)', marginRight: 4 }}>Showing</span>
        {activeFilters.map((f) => <span key={f.key} className="rx-tag">{f.label}<button onClick={f.clear} aria-label={`Remove ${f.label}`}><X size={12} /></button></span>)}
        <button className="link-btn" onClick={clearAll} style={{ fontSize: 12.5, marginLeft: 6 }}>Clear all</button>
      </div>}
    </div>

    {error && <div style={{ marginBottom: 16, padding: '10px 14px', background: '#f6e4e2', border: '1px solid #e7c3bf', color: '#7a3530', fontSize: 13, borderRadius: 3 }}>{error}</div>}

    {/* KPIs */}
    <div className="rx-kpis" style={{ opacity: loading && data ? 0.6 : 1, transition: 'opacity 0.15s' }}>
      {kpis.map((k) => <div key={k.lbl} className="tile" onClick={k.action} style={{ cursor: k.action ? 'pointer' : 'default' }} title={k.action ? 'Click to filter' : undefined}>
        <div className={`num ${k.cls || ''}`} style={{ fontSize: 28 }}>{k.num}</div>
        <div className="lbl">{k.lbl}</div>
        {k.sub && <div className="sub">{k.sub}</div>}
      </div>)}
    </div>

    {data && summary.total > 0 && <Breakdown breakdowns={data.breakdowns} params={params} onPick={onPick} />}

    {/* Results */}
    <div className="rx-panel">
      <div className="rx-panel-head">
        <div>
          <h2>Results</h2>
          <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 2 }}>
            {loading && !data ? 'Loading…' : summary.total ? `${(page - 1) * limit + 1}–${Math.min(page * limit, summary.total)} of ${summary.total} report${summary.total === 1 ? '' : 's'} · click a row for full details` : 'No reports'}
          </div>
        </div>
        <label style={{ fontSize: 12, color: 'var(--ink-soft)', display: 'flex', alignItems: 'center', gap: 6 }}>Rows
          <select value={limit} onChange={(e) => update({ limit: e.target.value === '25' ? '' : e.target.value })} style={{ height: 28, border: '1px solid var(--line)', borderRadius: 3, fontFamily: 'inherit', fontSize: 12, background: 'var(--white)' }}>
            {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {loading && !data ? <div className="empty-note" style={{ padding: 24, display: 'flex', alignItems: 'center', gap: 8 }}><Loader2 className="h-4 w-4 animate-spin" />Loading reports…</div>
        : rows.length === 0 ? <div style={{ padding: '40px 18px', textAlign: 'center' }}>
          <div style={{ fontWeight: 600, color: 'var(--ink)' }}>{filtered ? 'No reports match these filters' : 'No reports submitted yet'}</div>
          <div style={{ fontSize: 13, color: 'var(--ink-soft)', marginTop: 4 }}>{filtered ? 'Try widening the date range or removing a filter.' : 'Reports appear here as soon as a team lead submits the final report.'}</div>
          {filtered && <Button size="sm" variant="outline" className="mt-4" onClick={clearAll}>Clear all filters</Button>}
        </div>
          : <div className="rx-results-scroll" style={{ overflowX: 'auto', opacity: loading ? 0.6 : 1, transition: 'opacity 0.15s' }}>
            {/* Inside a horizontal scroll box a sticky header's 52px offset is measured from the box,
                which pushed the header down over the first row. Pin it to the top of the box instead. */}
            <style>{'.rx-results-scroll .rx-table th { top: 0; }'}</style>
            <table className="rx-table">
              <thead><tr>
                <SortHeader label="Submitted" field="submittedAt" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort} />
                <SortHeader label="Audit no." field="auditNumber" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort} />
                <SortHeader label="Hospital" field="hospital" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort} style={{ minWidth: 220 }} />
                <SortHeader label="District" field="district" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort} />
                <SortHeader label="Team" field="team" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort} />
                <SortHeader label="Assessment" field="assessment" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort} />
                <SortHeader label="Turnaround" field="turnaround" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort} />
                <th title="Report file attached"><Paperclip size={12} /></th>
              </tr></thead>
              <tbody>
                {rows.map((row, index) => <tr key={row._id} className={index === selectedIndex ? 'selected' : ''} onClick={() => setSelectedIndex(index)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setSelectedIndex(index); }}>
                  <td className="tabnum" style={{ whiteSpace: 'nowrap' }}>{formatDate(row.submittedAt)}</td>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}>{row.auditNumber}</td>
                  <td><div style={{ fontWeight: 500 }}>{row.hospital?.facilityName || '—'}</div><div className="row-meta">{[row.hospital?.facilityId, row.hospital?.hospitalType].filter(Boolean).join(' · ')}</div></td>
                  <td>{row.hospital?.district || '—'}</td>
                  <td><div>{row.team?.teamName || '—'}</div>{row.teamLead && <div className="row-meta">{row.teamLead}</div>}</td>
                  <td><AssessmentPill value={row.isSuspicious} />{row.suspicionRemarks && <div className="row-meta" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.suspicionRemarks}>{row.suspicionRemarks}</div>}</td>
                  <td className="tabnum" style={{ whiteSpace: 'nowrap', color: 'var(--ink-soft)' }}>{turnaround(row.turnaroundDays)}</td>
                  <td>{row.hasFile ? <Paperclip size={13} style={{ color: 'var(--teal)' }} aria-label="Report file attached" /> : <span style={{ color: 'var(--line)' }}>—</span>}</td>
                </tr>)}
              </tbody>
            </table>
          </div>}

      {data?.pages > 1 && <div className="pagination" style={{ padding: '0 18px 16px', justifyContent: 'flex-end' }}>
        <button className="page-btn" disabled={page <= 1} onClick={() => update({ page: page - 1 }, { keepPage: true })}>Previous</button>
        <span style={{ padding: '0 8px' }}>Page {page} of {data.pages}</span>
        <button className="page-btn" disabled={page >= data.pages} onClick={() => update({ page: page + 1 }, { keepPage: true })}>Next</button>
      </div>}
    </div>

    <ReportDetailDrawer
      row={selectedRow}
      onClose={() => setSelectedIndex(-1)}
      onPrev={selectedIndex > 0 ? () => setSelectedIndex((i) => i - 1) : undefined}
      onNext={selectedIndex >= 0 && selectedIndex < rows.length - 1 ? () => setSelectedIndex((i) => i + 1) : undefined}
    />
  </div>;
}

export default function ReportsPage() {
  return <Suspense fallback={<div style={{ color: 'var(--ink-soft)', fontSize: 13 }}>Loading reports…</div>}><ReportsExplorer /></Suspense>;
}
