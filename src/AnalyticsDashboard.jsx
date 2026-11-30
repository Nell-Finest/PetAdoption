import { useEffect, useState } from 'react';
import { api } from './api.js';

const reports = [
  ['complete', 'Complete system analytics'],
  ['users', 'User registration report'],
  ['pets', 'Pet listings report'],
  ['applications', 'Adoption applications report'],
  ['successful_adoptions', 'Successful adoptions report'],
  ['rehoming', 'Pet rehoming report'],
  ['admin_activity', 'Admin activity report'],
  ['notifications', 'Notification report'],
];

const tabs = [
  ['overview', 'Overview', 'bi-grid-1x2'],
  ['users', 'Users', 'bi-people'],
  ['pets', 'Pets', 'bi-heart'],
  ['adoptions', 'Adoptions', 'bi-house-heart'],
  ['rehoming', 'Rehoming', 'bi-arrow-left-right'],
  ['operations', 'Operations', 'bi-clipboard-data'],
  ['notifications', 'Notifications', 'bi-bell'],
];

const chartColors = ['#558766', '#e3a65f', '#6a8bb5', '#b77b8d', '#8880b2', '#8e9a62'];

function number(value) {
  return Number(value || 0);
}

function formatNumber(value) {
  return number(value).toLocaleString();
}

function percentText(value) {
  if (value === null || value === undefined) return 'New this period';
  return `${value > 0 ? '+' : ''}${value}% vs previous period`;
}

function safeCell(value) {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

function reportFilterSummary(filters) {
  const excluded = ['from','to','previous_from','previous_to','days','grain','period'];
  return Object.entries(filters)
    .filter(([key, value]) => !excluded.includes(key) && value !== '' && value !== null)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ') || 'None';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function spreadsheetColumn(index) {
  let value = index + 1;
  let letters = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return letters;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function write16(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

function write32(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function storedZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) |
    ((now.getMonth() + 1) << 5) | now.getDate();

  files.forEach(([filename, contents]) => {
    const nameBytes = encoder.encode(filename);
    const dataBytes = encoder.encode(contents);
    const checksum = crc32(dataBytes);
    const localHeader = new Uint8Array(30 + nameBytes.length);
    write32(localHeader, 0, 0x04034b50);
    write16(localHeader, 4, 20);
    write16(localHeader, 6, 0x0800);
    write16(localHeader, 8, 0);
    write16(localHeader, 10, dosTime);
    write16(localHeader, 12, dosDate);
    write32(localHeader, 14, checksum);
    write32(localHeader, 18, dataBytes.length);
    write32(localHeader, 22, dataBytes.length);
    write16(localHeader, 26, nameBytes.length);
    write16(localHeader, 28, 0);
    localHeader.set(nameBytes, 30);
    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    write32(centralHeader, 0, 0x02014b50);
    write16(centralHeader, 4, 20);
    write16(centralHeader, 6, 20);
    write16(centralHeader, 8, 0x0800);
    write16(centralHeader, 10, 0);
    write16(centralHeader, 12, dosTime);
    write16(centralHeader, 14, dosDate);
    write32(centralHeader, 16, checksum);
    write32(centralHeader, 20, dataBytes.length);
    write32(centralHeader, 24, dataBytes.length);
    write16(centralHeader, 28, nameBytes.length);
    write16(centralHeader, 30, 0);
    write16(centralHeader, 32, 0);
    write16(centralHeader, 34, 0);
    write16(centralHeader, 36, 0);
    write32(centralHeader, 38, 0);
    write32(centralHeader, 42, localOffset);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);
    localOffset += localHeader.length + dataBytes.length;
  });

  const centralDirectory = new Uint8Array(centralParts.reduce((total, part) => total + part.length, 0));
  let centralCursor = 0;
  centralParts.forEach((part) => {
    centralDirectory.set(part, centralCursor);
    centralCursor += part.length;
  });
  const end = new Uint8Array(22);
  write32(end, 0, 0x06054b50);
  write16(end, 4, 0);
  write16(end, 6, 0);
  write16(end, 8, files.length);
  write16(end, 10, files.length);
  write32(end, 12, centralDirectory.length);
  write32(end, 16, localOffset);
  write16(end, 20, 0);

  return new Blob([...localParts, centralDirectory, end], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function excelCell(reference, value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${reference}"><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${reference}" t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(safeCell(value))}</t></is></c>`;
}

function buildXlsx(report, rows) {
  const metadataRows = [
    [report.title],
    [`Generated: ${new Date(report.generated_at).toLocaleString()}`],
    [`Selected dates: ${report.filters.from} to ${report.filters.to}`],
    [`Total records: ${report.pagination.total}`],
    [`Filters: ${reportFilterSummary(report.filters)}`],
    [],
    report.columns,
    ...rows.map((row) => report.columns.map((column) => row[column])),
  ];
  const sheetRows = metadataRows.map((values, rowIndex) => {
    const cells = values.map((value, columnIndex) => excelCell(`${spreadsheetColumn(columnIndex)}${rowIndex + 1}`, value)).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  const workbookXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Analytics" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
  return storedZip([
    ['[Content_Types].xml', contentTypes],
    ['_rels/.rels', rootRels],
    ['xl/workbook.xml', workbookXml],
    ['xl/_rels/workbook.xml.rels', workbookRels],
    ['xl/worksheets/sheet1.xml', sheetXml],
  ]);
}

function reportFileName(report, extension) {
  const safeTitle = report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${safeTitle}-${report.filters.from}-to-${report.filters.to}.${extension}`;
}

function exportCsv(report, rows) {
  const metadata = [
    [report.title],
    [`Generated: ${new Date(report.generated_at).toLocaleString()}`],
    [`Selected dates: ${report.filters.from} to ${report.filters.to}`],
    [`Total records: ${report.pagination.total}`],
    [`Filters: ${reportFilterSummary(report.filters)}`],
    [],
    report.columns,
    ...rows.map((row) => report.columns.map((column) => row[column])),
  ];
  const csv = `\uFEFF${metadata.map((row) => row.map(csvEscape).join(',')).join('\r\n')}`;
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), reportFileName(report, 'csv'));
}

function exportXlsx(report, rows) {
  downloadBlob(buildXlsx(report, rows), reportFileName(report, 'xlsx'));
}

async function exportPdf(report, rows) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({ orientation: report.columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFontSize(16);
  doc.text(report.title, 14, 17);
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date(report.generated_at).toLocaleString()}`, 14, 24);
  doc.text(`Selected dates: ${report.filters.from} to ${report.filters.to}`, 14, 30);
  doc.text(`Total records: ${report.pagination.total}`, 14, 36);
  const filterLines = doc.splitTextToSize(`Filters: ${reportFilterSummary(report.filters)}`, doc.internal.pageSize.getWidth() - 28);
  doc.text(filterLines, 14, 42);
  autoTable(doc, {
    startY: 46 + filterLines.length * 4,
    head: [report.columns],
    body: rows.map((row) => report.columns.map((column) => safeCell(row[column]))),
    styles: { fontSize: 7, cellPadding: 2, overflow: 'linebreak' },
    headStyles: { fillColor: [53, 106, 76] },
    didDrawPage: () => {
      const pageCount = doc.internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.text(`Page ${doc.internal.getCurrentPageInfo().pageNumber} of ${pageCount}`, doc.internal.pageSize.getWidth() - 34, doc.internal.pageSize.getHeight() - 8);
    },
  });
  const pages = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.text(`Page ${page} of ${pages}`, doc.internal.pageSize.getWidth() - 34, doc.internal.pageSize.getHeight() - 8);
  }
  doc.save(reportFileName(report, 'pdf'));
}

function AnalyticsDashboard({ analytics, filters, onApplyFilters, loading, onNavigate }) {
  const [draft, setDraft] = useState(filters);
  const [tab, setTab] = useState('overview');
  useEffect(() => setDraft(filters), [filters]);

  function applyFilters(event) {
    event.preventDefault();
    onApplyFilters({ ...draft });
  }

  return (
    <section className="container page-section analytics-dashboard">
      <div className="page-title">
        <div><span className="eyebrow">SYSTEM INSIGHTS</span><h1>Analytics & reports</h1><p>Measure registrations, listings, adoptions, rehoming activity, and operations using recorded system data.</p></div>
        <button className="btn btn-outline-green rounded-pill" type="button" onClick={() => onApplyFilters({ ...filters })} disabled={loading}>
          <i className="bi bi-arrow-clockwise me-2" />Refresh
        </button>
      </div>

      <form className="analytics-filter-panel" onSubmit={applyFilters}>
        <div className="analytics-filter-grid">
          <label className="analytics-filter-field"><span>Date range</span>
            <select className="form-select" value={draft.period} onChange={(event) => setDraft({ ...draft, period: event.target.value })}>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last_7_days">Last 7 days</option>
              <option value="last_30_days">Last 30 days</option>
              <option value="this_month">This month</option>
              <option value="last_month">Last month</option>
              <option value="this_year">This year</option>
              <option value="custom">Custom date range</option>
            </select>
          </label>
          {draft.period === 'custom' && <>
            <label className="analytics-filter-field"><span>From</span><input className="form-control" type="date" required value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></label>
            <label className="analytics-filter-field"><span>To</span><input className="form-control" type="date" required value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>
          </>}
          <label className="analytics-filter-field"><span>Pet category</span>
            <select className="form-select" value={draft.pet_type} onChange={(event) => setDraft({ ...draft, pet_type: event.target.value })}>
              <option value="">All categories</option>{['Dog','Cat','Rabbit','Bird','Other'].map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label className="analytics-filter-field"><span>Pet availability</span>
            <select className="form-select" value={draft.pet_status} onChange={(event) => setDraft({ ...draft, pet_status: event.target.value })}>
              <option value="">All availability statuses</option>{['Available','Pending Adoption','Adopted'].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label className="analytics-filter-field"><span>Rehoming review</span>
            <select className="form-select" value={draft.review_status} onChange={(event) => setDraft({ ...draft, review_status: event.target.value })}>
              <option value="">All review statuses</option>{['Pending','Needs More Information','Resubmitted for Review','Approved','Rejected'].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label className="analytics-filter-field"><span>Application status</span>
            <select className="form-select" value={draft.application_status} onChange={(event) => setDraft({ ...draft, application_status: event.target.value })}>
              <option value="">All application statuses</option>{['Pending','Under Review','For Interview','Approved','Rejected','Completed'].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label className="analytics-filter-field"><span>Administrator / staff / investigator</span>
            <select className="form-select" value={draft.admin_id} onChange={(event) => setDraft({ ...draft, admin_id: event.target.value })}>
              <option value="">All reviewers</option>{(analytics?.reviewers || []).map((reviewer) => <option key={reviewer.id} value={reviewer.id}>{reviewer.full_name} ({reviewer.role})</option>)}
            </select>
          </label>
          <div className="analytics-filter-actions">
            <button type="submit" className="btn btn-green rounded-pill px-4" disabled={loading}><i className="bi bi-funnel me-2" />Apply filters</button>
            <button type="button" className="btn btn-light rounded-pill px-4" onClick={() => {
              const cleared = { period: 'last_30_days', from: '', to: '', pet_type: '', pet_status: '', review_status: '', application_status: '', admin_id: '' };
              setDraft(cleared);
              onApplyFilters(cleared);
            }}>Reset</button>
          </div>
        </div>
      </form>

      {analytics?.filters && <p className="analytics-scope-note">
        Showing {analytics.filters.from} through {analytics.filters.to}. Lifetime values are shown on cards; their comparison text uses matching activity in this range versus the previous equal-length range. Status breakdowns show the current status of records created in the selected range.
      </p>}
      {loading && <div className="analytics-loading" role="status"><span className="spinner-border spinner-border-sm me-2" />Loading analytics…</div>}
      {!loading && analytics && <>
        <nav className="analytics-tabs" aria-label="Analytics sections">
          {tabs.map(([key, label, icon]) => <button type="button" key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><i className={`bi ${icon}`} />{label}</button>)}
        </nav>
        {tab === 'overview' && <OverviewSection analytics={analytics} onNavigate={onNavigate} />}
        {tab === 'users' && <UsersSection analytics={analytics} />}
        {tab === 'pets' && <PetsSection analytics={analytics} />}
        {tab === 'adoptions' && <AdoptionsSection analytics={analytics} />}
        {tab === 'rehoming' && <RehomingSection analytics={analytics} />}
        {tab === 'operations' && <OperationsSection analytics={analytics} />}
        {tab === 'notifications' && <NotificationsSection analytics={analytics} />}
        <ReportSection filters={filters} />
      </>}
      {!loading && !analytics && <div className="analytics-empty"><i className="bi bi-bar-chart-line" /><h2>No analytics loaded</h2><p>Apply a date range to load system reports.</p></div>}
    </section>
  );
}

function MetricLinkCard({ icon, label, total, periodCount, change, onClick }) {
  return (
    <button className="analytics-metric-card" type="button" onClick={onClick}>
      <span className="analytics-metric-icon"><i className={`bi ${icon}`} /></span>
      <span className="analytics-metric-label">{label}</span>
      <strong>{formatNumber(total)}</strong>
      <small>{formatNumber(periodCount)} in selected period · {percentText(change)}</small>
    </button>
  );
}

function OverviewSection({ analytics, onNavigate }) {
  const all = analytics.all_time_totals;
  const range = analytics.totals;
  const changes = analytics.percentage_changes;
  const metrics = [
    ['bi-people','Total registered users',all.registered_users,range.registered_users,'registered_users','users'],
    ['bi-person-check','Verified users',all.verified_users,range.verified_users,'verified_users','users'],
    ['bi-person-x','Unverified users',all.unverified_users,range.unverified_users,'unverified_users','users'],
    ['bi-heart','Total pets listed',all.total_pets,range.total_pets,'total_pets','manage-pets'],
    ['bi-house-heart','Available pets',all.available_pets,range.available_pets,'available_pets','manage-pets'],
    ['bi-hourglass-split','Pending pet submissions',all.pending_submissions,range.pending_submissions,'pending_submissions','review-pets'],
    ['bi-chat-square-text','Needs more information',all.needs_information_submissions,range.needs_information_submissions,'needs_information_submissions','review-pets'],
    ['bi-check2-circle','Approved submissions',all.approved_submissions,range.approved_submissions,'approved_submissions','review-pets'],
    ['bi-x-circle','Rejected submissions',all.rejected_submissions,range.rejected_submissions,'rejected_submissions','review-pets'],
    ['bi-card-checklist','Adoption applications',all.total_applications,range.total_applications,'total_applications','applications'],
    ['bi-hourglass','Pending applications',all.pending_applications,range.pending_applications,'pending_applications','applications'],
    ['bi-clipboard-check','Approved applications',all.approved_applications,range.approved_applications,'approved_applications','applications'],
    ['bi-clipboard-x','Rejected applications',all.rejected_applications,range.rejected_applications,'rejected_applications','applications'],
    ['bi-stars','Recorded adoptions',all.recorded_adoptions,range.recorded_adoptions,'recorded_adoptions','applications'],
    ['bi-house-check','Successfully rehomed pets',all.successfully_rehomed_pets,range.successfully_rehomed_pets,'successfully_rehomed_pets','review-pets'],
  ];
  return <>
    <div className="analytics-metric-grid">
      {metrics.map(([icon,label,total,periodCount,key,page]) => <MetricLinkCard key={key} icon={icon} label={label} total={total} periodCount={periodCount} change={changes[key]} onClick={() => onNavigate(page)} />)}
    </div>
    <div className="row g-3 mt-2">
      <div className="col-12"><TrendChart trends={analytics.trends} /></div>
      <div className="col-lg-6"><AnalyticsBreakdown title="Adoption application status" rows={analytics.adoptions.by_application_status} /></div>
      <div className="col-lg-6"><AnalyticsBreakdown title="Rehoming review status" rows={analytics.rehoming.by_status} /></div>
      <div className="col-lg-4"><RateCard title="Email verification rate" value={analytics.users.verification.reduce((sum, row) => sum + number(row.count), 0) > 0
        ? (number(analytics.totals.verified_users) / number(analytics.totals.registered_users)) * 100 : 0} note="Verified accounts / registrations in range" /></div>
      <div className="col-lg-4"><RateCard title="Adoption success rate" value={analytics.adoptions.success_rate} note="Completed applications / eligible applications (excluding rejected)" /></div>
      <div className="col-lg-4"><RateCard title="Rehoming completion rate" value={analytics.rehoming.completion_rate} note="Successful adoptions from approved submissions" /></div>
    </div>
  </>;
}

function UsersSection({ analytics }) {
  const participation = analytics.users.participation;
  return <div className="row g-3 analytics-content">
    <div className="col-lg-6"><DonutChart title="Verified versus unverified registrations" rows={analytics.users.verification} /></div>
    <div className="col-lg-6"><AnalyticsBreakdown title="Registrations by account role" rows={analytics.users.by_role} /></div>
    <div className="col-lg-4"><MetricCard label="Registered in range" value={analytics.totals.registered_users} icon="bi-person-add" /></div>
    <div className="col-lg-4"><MetricCard label="Active accounts in range" value={analytics.totals.active_users} icon="bi-person-check" /></div>
    <div className="col-lg-4"><MetricCard label="Inactive accounts in range" value={analytics.totals.inactive_users} icon="bi-person-dash" /></div>
    <div className="col-12"><TrendChart trends={analytics.trends} series={['registrations']} title="User registration growth" /></div>
    <div className="col-lg-5"><article className="analytics-card"><h3>Participation by activity</h3><div className="analytics-stat-list">
      <div><span>Users submitting rehoming pets</span><strong>{formatNumber(participation.users_submitting_pets)}</strong></div>
      <div><span>Users applying to adopt</span><strong>{formatNumber(participation.users_applying)}</strong></div>
      <div><span>Users doing both</span><strong>{formatNumber(participation.users_doing_both)}</strong></div>
    </div></article></div>
    <div className="col-lg-7"><AnalyticsBreakdown title="Most active users by recorded action" rows={analytics.users.most_active.map((user) => ({ label: user.full_name, count: user.actions }))} /></div>
    <div className="col-12"><article className="analytics-card"><h3>Most active user details</h3><div className="table-responsive"><table className="table table-sm align-middle mb-0"><thead><tr><th>User</th><th>Role</th><th>Recorded actions</th></tr></thead><tbody>
      {analytics.users.most_active.map((user) => <tr key={user.id}><td>{user.full_name}</td><td>{user.role}</td><td>{formatNumber(user.actions)}</td></tr>)}
      {!analytics.users.most_active.length && <tr><td colSpan="3">No recorded activity in this range.</td></tr>}
    </tbody></table></div></article></div>
  </div>;
}

function PetsSection({ analytics }) {
  return <div className="row g-3 analytics-content">
    <div className="col-lg-6"><AnalyticsBreakdown title="Pet categories" rows={analytics.pets.by_type} /></div>
    <div className="col-lg-6"><AnalyticsBreakdown title="Current availability" rows={analytics.pets.by_status} /></div>
    <div className="col-lg-6"><AnalyticsBreakdown title="Age groups" rows={analytics.pets.by_age} /></div>
    <div className="col-lg-6"><DonutChart title="Gender distribution" rows={analytics.pets.by_gender} /></div>
    <div className="col-lg-6"><AnalyticsBreakdown title="Vaccination status" rows={analytics.pets.vaccination} /></div>
    <div className="col-lg-6"><DonutChart title="Health information recorded" rows={analytics.pets.health_information} /></div>
    <div className="col-12"><MetricCard label="Approved public listings" value={analytics.totals.available_pets} icon="bi-house-heart" /></div>
  </div>;
}

function AdoptionsSection({ analytics }) {
  return <div className="row g-3 analytics-content">
    <div className="col-lg-6"><AnalyticsBreakdown title="Application status" rows={analytics.adoptions.by_application_status} /></div>
    <div className="col-lg-6"><AnalyticsBreakdown title="Recorded adoptions by pet category" rows={analytics.adoptions.adopted_by_type} /></div>
    <div className="col-lg-4"><RateCard title="Adoption success rate" value={analytics.adoptions.success_rate} note="Completed applications / eligible applications (excluding rejected)" /></div>
    <div className="col-lg-4"><MetricCard label="Average review time" value={analytics.adoptions.average_review_hours === null ? '—' : `${analytics.adoptions.average_review_hours} hrs`} icon="bi-stopwatch" /></div>
    <div className="col-lg-4"><MetricCard label="Average time to adoption" value={analytics.adoptions.average_days_to_adoption === null ? '—' : `${analytics.adoptions.average_days_to_adoption} days`} icon="bi-calendar2-check" /></div>
    <div className="col-12"><TrendChart trends={analytics.trends} series={['applications','adoptions']} title="Applications and recorded adoptions" /></div>
    <div className="col-12"><p className="analytics-footnote">Recorded adoptions come from the adoption history transaction table. An approved pet submission is not counted as an adoption.</p></div>
  </div>;
}

function RehomingSection({ analytics }) {
  const reviewed = number(analytics.totals.approved_submissions) + number(analytics.totals.rejected_submissions);
  const approvalRate = reviewed ? (number(analytics.totals.approved_submissions) / reviewed) * 100 : 0;
  return <div className="row g-3 analytics-content">
    <div className="col-lg-6"><DonutChart title="Rehoming review status" rows={analytics.rehoming.by_status} /></div>
    <div className="col-lg-6"><TrendChart trends={analytics.trends} series={['pet_submissions']} title="Rehoming submission trend" /></div>
    <div className="col-lg-3"><MetricCard label="Submissions in range" value={analytics.totals.rehoming_submissions} icon="bi-inbox" /></div>
    <div className="col-lg-3"><MetricCard label="Information requests" value={analytics.rehoming.information_requests} icon="bi-question-circle" /></div>
    <div className="col-lg-3"><MetricCard label="Owner responses" value={analytics.rehoming.owner_responses} icon="bi-reply" /></div>
    <div className="col-lg-3"><MetricCard label="Repeated requests" value={analytics.rehoming.repeated_requests} icon="bi-arrow-repeat" /></div>
    <div className="col-lg-4"><RateCard title="Pet approval rate" value={approvalRate} note="Approved / approved plus rejected submissions in range" /></div>
    <div className="col-lg-4"><RateCard title="Rehoming completion rate" value={analytics.rehoming.completion_rate} note="Rehomed pets / approved submissions from this cohort" /></div>
    <div className="col-lg-4"><MetricCard label="Average owner response time" value={analytics.rehoming.average_owner_response_hours === null ? '—' : `${analytics.rehoming.average_owner_response_hours} hrs`} icon="bi-stopwatch" /></div>
    <div className="col-12"><MetricCard label="Average admin review time" value={analytics.rehoming.average_review_hours === null ? '—' : `${analytics.rehoming.average_review_hours} hrs`} icon="bi-clipboard-check" /></div>
  </div>;
}

function OperationsSection({ analytics }) {
  return <div className="row g-3 analytics-content">
    <div className="col-md-6"><MetricCard label="Pet reviews pending over 48 hours" value={analytics.pending_tasks.overdue_pet_reviews} icon="bi-hourglass-bottom" /></div>
    <div className="col-md-6"><MetricCard label="Applications pending over 48 hours" value={analytics.pending_tasks.overdue_applications} icon="bi-clock-history" /></div>
    <div className="col-12"><article className="analytics-card"><h3>Admin and staff activity</h3><div className="table-responsive"><table className="table table-sm align-middle mb-0"><thead><tr><th>Staff member</th><th>Role</th><th>Activity log entries</th><th>Pet reviews</th><th>Approved</th><th>Rejected</th><th>Information requests</th><th>Application reviews</th></tr></thead><tbody>
      {analytics.admin_performance.map((person) => <tr key={person.id}><td>{person.full_name}</td><td>{person.role}</td><td>{formatNumber(person.actions)}</td><td>{formatNumber(person.pet_reviews)}</td><td>{formatNumber(person.pets_approved)}</td><td>{formatNumber(person.pets_rejected)}</td><td>{formatNumber(person.information_requests)}</td><td>{formatNumber(person.application_reviews)}</td></tr>)}
      {!analytics.admin_performance.length && <tr><td colSpan="8">No administrator, staff, or investigator activity in this range.</td></tr>}
    </tbody></table></div></article></div>
    <div className="col-12"><article className="analytics-card"><h3>Recent recorded actions and review decisions</h3><div className="table-responsive"><table className="table table-sm align-middle mb-0"><thead><tr><th>Date</th><th>Actor</th><th>Action</th><th>Record</th><th>Status change</th></tr></thead><tbody>
      {analytics.admin_activity.map((event, index) => <tr key={`${event.record_type}-${event.record_id}-${event.created_at}-${index}`}>
        <td>{new Date(event.created_at).toLocaleString()}</td><td>{event.actor || 'System'}</td><td>{String(event.action).replaceAll('_', ' ')}</td>
        <td>{event.record_type}{event.record_id ? ` #${event.record_id}` : ''}</td>
        <td>{event.previous_status || event.updated_status ? `${event.previous_status || '—'} → ${event.updated_status || '—'}` : event.details || '—'}</td>
      </tr>)}
      {!analytics.admin_activity.length && <tr><td colSpan="5">No activity recorded in this range.</td></tr>}
    </tbody></table></div><p className="analytics-footnote mb-0 mt-2">Pending items older than 48 hours are shown as an operational attention flag; the system does not currently store per-item review assignments or an SLA.</p></article></div>
  </div>;
}

function NotificationsSection({ analytics }) {
  const summary = analytics.notifications.summary;
  const verification = analytics.email_verification;
  return <div className="row g-3 analytics-content">
    <div className="col-lg-6"><DonutChart title="Read versus unread notifications" rows={[
      { label: 'Read', count: summary.read },
      { label: 'Unread', count: summary.unread },
    ]} /></div>
    <div className="col-lg-6"><AnalyticsBreakdown title="Notifications by category" rows={analytics.notifications.by_type} /></div>
    <div className="col-12"><TrendChart trends={analytics.trends} series={['notifications']} title="Notification activity" /></div>
    <div className="col-lg-3"><MetricCard label="Notifications sent" value={summary.total} icon="bi-bell" /></div>
    <div className="col-lg-3"><MetricCard label="Read" value={summary.read} icon="bi-envelope-open" /></div>
    <div className="col-lg-3"><MetricCard label="Unread" value={summary.unread} icon="bi-envelope" /></div>
    <div className="col-lg-3"><MetricCard label="Delivery failures" value="Not tracked" icon="bi-info-circle" /></div>
    <div className="col-lg-4"><MetricCard label="Verification codes issued (retained 30 days)" value={verification.codes_sent} icon="bi-send" /></div>
    <div className="col-lg-4"><MetricCard label="Successful email verifications" value={verification.successful_verifications} icon="bi-envelope-check" /></div>
    <div className="col-lg-4"><MetricCard label="Incorrect code attempts" value={verification.failed_attempts} icon="bi-shield-exclamation" /></div>
    <div className="col-lg-6"><RateCard title="Email verification rate" value={verification.success_rate} note="Successfully verified retained codes / codes issued in range" /></div>
    <div className="col-lg-6"><article className="analytics-card"><h3>Email delivery tracking</h3><p className="analytics-footnote mb-0">Delivery failures are not persisted by the current mailer. Verification rows are purged after 30 days, so code totals outside that retention window are unavailable. No delivery failure count is estimated.</p></article></div>
  </div>;
}

function MetricCard({ label, value, icon }) {
  return <article className="metric-card analytics-plain-metric"><div className="metric-icon"><i className={`bi ${icon}`} /></div><span>{label}</span><strong>{typeof value === 'number' ? formatNumber(value) : value}</strong></article>;
}

function RateCard({ title, value, note }) {
  const normalized = Math.min(100, Math.max(0, number(value)));
  return <article className="analytics-rate-card"><div><span>{title}</span><strong>{normalized.toFixed(1)}%</strong></div><div className="analytics-rate-track"><span style={{ width: `${normalized}%` }} /></div><small>{note}</small></article>;
}

function AnalyticsBreakdown({ title, rows }) {
  const values = rows.map((row) => ({ label: row.label ?? row.type ?? row.status ?? row.event_type, count: number(row.count) }));
  const maximum = Math.max(1, ...values.map((row) => row.count));
  return <article className="analytics-card"><h3>{title}</h3>
    {values.length ? <div className="analytics-bars">{values.map((row) => <div className="analytics-bar-row" key={row.label}>
      <div className="analytics-bar-label"><span>{row.label}</span><strong>{formatNumber(row.count)}</strong></div>
      <div className="analytics-bar-track"><span style={{ width: `${(row.count / maximum) * 100}%` }} /></div>
    </div>)}</div> : <p className="analytics-footnote mb-0">No matching records in this range.</p>}
  </article>;
}

function DonutChart({ title, rows }) {
  const values = rows.map((row) => ({ label: row.label ?? row.event_type, count: number(row.count) }));
  const total = values.reduce((sum, row) => sum + row.count, 0);
  let progress = 0;
  const stops = values.map((row, index) => {
    const start = progress;
    progress += total ? (row.count / total) * 100 : 0;
    return `${chartColors[index % chartColors.length]} ${start}% ${progress}%`;
  });
  return <article className="analytics-card"><h3>{title}</h3>
    {total ? <div className="analytics-donut-layout">
      <div className="analytics-donut" role="img" aria-label={`${formatNumber(total)} records`} style={{ background: `conic-gradient(${stops.join(', ')})` }}><span>{formatNumber(total)}</span></div>
      <ul className="analytics-donut-legend">{values.map((row, index) => <li key={row.label}><i style={{ background: chartColors[index % chartColors.length] }} /><span>{row.label}</span><strong>{formatNumber(row.count)}</strong></li>)}</ul>
    </div> : <p className="analytics-footnote mb-0">No matching records in this range.</p>}
  </article>;
}

function TrendChart({ trends, series, title = 'Activity trends' }) {
  const definitions = [
    ['registrations','Registrations','#558766'],
    ['pet_submissions','Pet submissions','#e3a65f'],
    ['applications','Applications','#6a8bb5'],
    ['adoptions','Recorded adoptions','#b77b8d'],
    ['notifications','Notifications','#8880b2'],
  ].filter(([key]) => !series || series.includes(key));
  const rows = trends || [];
  const maxValue = Math.max(1, ...rows.flatMap((row) => definitions.map(([key]) => number(row[key]))));
  const visible = rows.some((row) => definitions.some(([key]) => number(row[key]) > 0));
  const width = 760;
  const height = 220;
  const inset = { left: 36, right: 12, top: 16, bottom: 30 };
  const plotWidth = width - inset.left - inset.right;
  const plotHeight = height - inset.top - inset.bottom;
  const pointFor = (index, value) => ({
    x: inset.left + (rows.length <= 1 ? plotWidth / 2 : (index / (rows.length - 1)) * plotWidth),
    y: inset.top + plotHeight - (number(value) / maxValue) * plotHeight,
  });
  return <article className="analytics-card analytics-trend-card"><div className="analytics-card-heading"><div><h3>{title}</h3><p>Grouped by {rows[0]?.bucket?.length === 7 ? 'month' : 'day'} in the selected range</p></div>
    <div className="analytics-legend">{definitions.map(([key,label,color]) => <span key={key}><i style={{ background: color }} />{label}</span>)}</div>
  </div>
    {visible ? <svg className="analytics-line-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
      {[0, 0.5, 1].map((fraction) => <g key={fraction}><line x1={inset.left} x2={width - inset.right} y1={inset.top + plotHeight * fraction} y2={inset.top + plotHeight * fraction} /><text x="0" y={inset.top + plotHeight * fraction + 4}>{Math.round(maxValue * (1 - fraction))}</text></g>)}
      {definitions.map(([key,label,color]) => {
        const points = rows.map((row,index) => pointFor(index,row[key]));
        return <g key={key}><polyline fill="none" stroke={color} strokeWidth="3" points={points.map((point) => `${point.x},${point.y}`).join(' ')} />
          {points.map((point,index) => <circle key={`${key}-${rows[index].bucket}`} cx={point.x} cy={point.y} r="3.5" fill={color}><title>{`${rows[index].bucket}: ${number(rows[index][key])} ${label.toLowerCase()}`}</title></circle>)}
        </g>;
      })}
      {rows.filter((_,index) => index === 0 || index === rows.length - 1 || index % Math.ceil(rows.length / 6) === 0).map((row,index) => {
        const originalIndex = rows.indexOf(row);
        const point = pointFor(originalIndex,0);
        return <text key={row.bucket} x={point.x} y={height - 7} textAnchor="middle">{row.bucket.slice(5)}</text>;
      })}
    </svg> : <p className="analytics-footnote mb-0">No activity recorded in this range.</p>}
  </article>;
}

function ReportSection({ filters }) {
  const [reportType, setReportType] = useState('complete');
  const [page, setPage] = useState(1);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api('analytics-report', { params: { ...filters, report: reportType, page, per_page: 50 } })
      .then((result) => { if (active) setReport(result.report); })
      .catch((requestError) => { if (active) setError(requestError.error || 'Could not load the report.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, page, reportType]);

  async function exportAll(format) {
    setExporting(true);
    setError('');
    try {
      const first = await api('analytics-report', { params: { ...filters, report: reportType, page: 1, per_page: 200 } });
      const reportData = first.report;
      if (reportData.pagination.total > 20000) throw new Error('This export exceeds 20,000 rows. Narrow the date range or filters and try again.');
      const rows = [...reportData.rows];
      for (let nextPage = 2; nextPage <= reportData.pagination.total_pages; nextPage += 1) {
        const next = await api('analytics-report', { params: { ...filters, report: reportType, page: nextPage, per_page: 200 } });
        rows.push(...next.report.rows);
      }
      if (format === 'csv') exportCsv(reportData, rows);
      if (format === 'xlsx') exportXlsx(reportData, rows);
      if (format === 'pdf') await exportPdf(reportData, rows);
    } catch (exportError) {
      setError(exportError.error || exportError.message || 'Could not generate the report file.');
    } finally {
      setExporting(false);
    }
  }

  const totalPages = report?.pagination?.total_pages || 1;
  return <section className="analytics-report-section">
    <div className="analytics-report-heading"><div><span className="eyebrow">DOWNLOADABLE REPORTS</span><h2>Reports</h2><p>Export filtered records without private contact details.</p></div>
      <div className="analytics-report-controls"><label className="analytics-filter-field"><span>Report</span><select className="form-select" value={reportType} onChange={(event) => { setReportType(event.target.value); setPage(1); }}>
        {reports.map(([value,label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
        <div className="analytics-export-buttons">
          {['csv','xlsx','pdf'].map((format) => <button type="button" className="btn btn-outline-green btn-sm rounded-pill" key={format} disabled={!report || exporting || loading} onClick={() => exportAll(format)}>
            {exporting ? <span className="spinner-border spinner-border-sm me-1" /> : <i className={`bi ${format === 'pdf' ? 'bi-filetype-pdf' : format === 'xlsx' ? 'bi-file-earmark-spreadsheet' : 'bi-filetype-csv'} me-1`} />}
            {format.toUpperCase()}
          </button>)}
        </div>
      </div>
    </div>
    {error && <div className="alert alert-danger" role="alert">{error}</div>}
    {loading && <div className="analytics-loading" role="status"><span className="spinner-border spinner-border-sm me-2" />Loading report…</div>}
    {!loading && report && <>
      <p className="analytics-report-meta"><strong>{report.title}</strong> · Generated {new Date(report.generated_at).toLocaleString()} · {formatNumber(report.pagination.total)} rows · {report.filters.from} to {report.filters.to}</p>
      {report.rows.length ? <div className="table-responsive analytics-report-table"><table className="table table-sm table-striped align-middle mb-0"><thead><tr>{report.columns.map((column) => <th key={column}>{column.replaceAll('_',' ')}</th>)}</tr></thead><tbody>
        {report.rows.map((row,index) => <tr key={`${page}-${index}`}>{report.columns.map((column) => <td key={column}>{typeof row[column] === 'boolean' ? (row[column] ? 'Yes' : 'No') : safeCell(row[column])}</td>)}</tr>)}
      </tbody></table></div> : <div className="analytics-empty compact"><p>No report rows match the selected filters.</p></div>}
      <nav className="activity-pagination" aria-label="Report pagination">
        <button className="btn btn-outline-green rounded-pill" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {totalPages}</span>
        <button className="btn btn-outline-green rounded-pill" type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</button>
      </nav>
    </>}
  </section>;
}

export default AnalyticsDashboard;
