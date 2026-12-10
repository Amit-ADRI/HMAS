const mongoose = require('mongoose');
const XLSX = require('xlsx');
const Audit = require('../models/Audit');

/*
 * Reports explorer — read-only retrieval over submitted (final) audit reports.
 *
 *   GET /api/v1/reports            list + summary + breakdowns (paginated)
 *   GET /api/v1/reports/filters    option lists for the filter bar
 *   GET /api/v1/reports/export     Excel workbook of every row matching the filters
 *
 * Every endpoint accepts the same filter query parameters:
 *   search, from, to (submission date, YYYY-MM-DD), district, state, team (Team _id),
 *   assessment (suspicious|genuine|unassessed), auditType, priority, hasFile (yes|no)
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const list = (value) => (value ? String(value).split(',').map((item) => item.trim()).filter(Boolean) : []);
const isObjectId = (value) => mongoose.Types.ObjectId.isValid(value) && String(new mongoose.Types.ObjectId(value)) === value;

const SORT_FIELDS = {
  submittedAt: 'submittedAt',
  auditNumber: 'auditNumber',
  hospital: 'hospital.facilityName',
  district: 'hospital.district',
  team: 'team.teamName',
  turnaround: 'turnaroundDays',
  assessment: 'isSuspicious',
};

// Joins every submitted audit with its hospital, report, current assignment,
// team and people, and derives submission date and turnaround.
const basePipeline = () => [
  { $match: { status: 'SUBMITTED' } },
  { $lookup: { from: 'hospitals', localField: 'hospital', foreignField: '_id', as: 'hospital' } },
  { $unwind: { path: '$hospital', preserveNullAndEmptyArrays: true } },
  { $lookup: { from: 'auditreports', localField: '_id', foreignField: 'audit', as: 'report' } },
  { $unwind: { path: '$report', preserveNullAndEmptyArrays: true } },
  {
    $lookup: {
      from: 'assignments',
      let: { auditId: '$_id' },
      pipeline: [
        { $match: { $expr: { $eq: ['$audit', '$$auditId'] }, status: { $nin: ['REASSIGNED', 'CANCELLED'] } } },
        { $sort: { assignedAt: -1 } },
        { $limit: 1 },
      ],
      as: 'assignment',
    },
  },
  { $unwind: { path: '$assignment', preserveNullAndEmptyArrays: true } },
  { $lookup: { from: 'teams', localField: 'assignment.team', foreignField: '_id', as: 'team' } },
  { $unwind: { path: '$team', preserveNullAndEmptyArrays: true } },
  { $lookup: { from: 'users', localField: 'team.teamLead', foreignField: '_id', as: 'teamLeadUser' } },
  { $unwind: { path: '$teamLeadUser', preserveNullAndEmptyArrays: true } },
  { $lookup: { from: 'users', localField: 'report.submittedBy', foreignField: '_id', as: 'submittedByUser' } },
  { $unwind: { path: '$submittedByUser', preserveNullAndEmptyArrays: true } },
  { $lookup: { from: 'auditschedules', localField: '_id', foreignField: 'audit', as: 'schedules' } },
  {
    $addFields: {
      submittedAt: { $ifNull: ['$report.submittedAt', '$updatedAt'] },
      hasFile: { $cond: [{ $ifNull: ['$report.uploadedFile.filename', false] }, true, false] },
      schedule: {
        // Current schedule only: rescheduled/cancelled entries are history; newest wins.
        $last: {
          $sortArray: { input: { $filter: { input: '$schedules', as: 'schedule', cond: { $eq: ['$schedule.status', 'SCHEDULED'] } } }, sortBy: { createdAt: 1 } },
        },
      },
    },
  },
  {
    $addFields: {
      turnaroundDays: {
        $cond: [
          { $ifNull: ['$assignment.assignedAt', false] },
          { $round: [{ $divide: [{ $subtract: ['$submittedAt', '$assignment.assignedAt'] }, DAY_MS] }, 1] },
          null,
        ],
      },
    },
  },
];

const buildFilters = (query) => {
  const match = {};
  const and = [];

  const districts = list(query.district);
  if (districts.length) match['hospital.district'] = { $in: districts };
  const states = list(query.state);
  if (states.length) match['hospital.state'] = { $in: states };
  const teams = list(query.team).filter(isObjectId).map((id) => new mongoose.Types.ObjectId(id));
  if (teams.length) match['team._id'] = { $in: teams };
  const auditTypes = list(query.auditType);
  if (auditTypes.length) match.auditType = { $in: auditTypes };
  const priorities = list(query.priority);
  if (priorities.length) match.priority = { $in: priorities };

  if (query.assessment === 'suspicious') match.isSuspicious = true;
  else if (query.assessment === 'genuine') match.isSuspicious = false;
  else if (query.assessment === 'unassessed') match.isSuspicious = { $nin: [true, false] };

  if (query.hasFile === 'yes') match.hasFile = true;
  else if (query.hasFile === 'no') match.hasFile = false;

  if (query.from || query.to) {
    match.submittedAt = {};
    if (query.from) {
      const from = new Date(`${query.from}T00:00:00`);
      if (!Number.isNaN(from.getTime())) match.submittedAt.$gte = from;
    }
    if (query.to) {
      const to = new Date(`${query.to}T23:59:59.999`);
      if (!Number.isNaN(to.getTime())) match.submittedAt.$lte = to;
    }
    if (!Object.keys(match.submittedAt).length) delete match.submittedAt;
  }

  const search = String(query.search || '').trim();
  if (search) {
    const regex = { $regex: escapeRegex(search), $options: 'i' };
    and.push({
      $or: [
        { auditNumber: regex },
        { 'hospital.facilityName': regex },
        { 'hospital.facilityId': regex },
        { 'hospital.district': regex },
        { 'team.teamName': regex },
        { 'teamLeadUser.name': regex },
        { suspicionRemarks: regex },
      ],
    });
  }
  if (and.length) match.$and = and;
  return match;
};

const rowProjection = {
  _id: 1,
  auditNumber: 1,
  auditBatchId: 1,
  auditType: 1,
  priority: 1,
  reason: 1,
  targetDate: 1,
  createdAt: 1,
  isSuspicious: 1,
  suspicionRemarks: 1,
  submittedAt: 1,
  turnaroundDays: 1,
  hasFile: 1,
  hospital: {
    _id: '$hospital._id',
    facilityId: '$hospital.facilityId',
    facilityName: '$hospital.facilityName',
    facilityType: '$hospital.facilityType',
    hospitalType: '$hospital.hospitalType',
    district: '$hospital.district',
    state: '$hospital.state',
    totalBedStrength: '$hospital.totalBedStrength',
    nodalOfficerName: '$hospital.nodalOfficerName',
    nodalOfficerNumber: '$hospital.nodalOfficerNumber',
  },
  team: { _id: '$team._id', teamId: '$team.teamId', teamName: '$team.teamName' },
  teamLead: { $ifNull: ['$teamLeadUser.name', '$team.teamLeadEmail'] },
  submittedBy: '$submittedByUser.name',
  assignedAt: '$assignment.assignedAt',
  acknowledgedAt: '$assignment.acknowledgedAt',
  scheduledDate: '$schedule.scheduledDate',
  // When the team pressed Start (there is no separate scheduling step).
  startedAt: { $last: { $map: { input: { $filter: { input: { $ifNull: ['$activityTimeline', []] }, cond: { $eq: ['$$this.action', 'AUDIT_STARTED'] } } }, in: '$$this.timestamp' } } },
  uploadedFile: { originalName: '$report.uploadedFile.originalName', size: '$report.uploadedFile.size' },
};

const breakdown = (groupKey, labelExpr) => [
  {
    $group: {
      _id: groupKey,
      label: { $first: labelExpr },
      total: { $sum: 1 },
      suspicious: { $sum: { $cond: [{ $eq: ['$isSuspicious', true] }, 1, 0] } },
      genuine: { $sum: { $cond: [{ $eq: ['$isSuspicious', false] }, 1, 0] } },
      avgTurnaround: { $avg: '$turnaroundDays' },
    },
  },
];

// GET /api/v1/reports
const listReports = async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 200);
  const sortField = SORT_FIELDS[req.query.sortBy] || 'submittedAt';
  const sortDir = req.query.sortOrder === 'asc' ? 1 : -1;

  const [result] = await Audit.aggregate([
    ...basePipeline(),
    { $match: buildFilters(req.query) },
    {
      $facet: {
        rows: [{ $sort: { [sortField]: sortDir, _id: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }, { $project: rowProjection }],
        summary: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              suspicious: { $sum: { $cond: [{ $eq: ['$isSuspicious', true] }, 1, 0] } },
              genuine: { $sum: { $cond: [{ $eq: ['$isSuspicious', false] }, 1, 0] } },
              withFile: { $sum: { $cond: ['$hasFile', 1, 0] } },
              hospitals: { $addToSet: '$hospital._id' },
              districts: { $addToSet: '$hospital.district' },
              teams: { $addToSet: '$team._id' },
              avgTurnaround: { $avg: '$turnaroundDays' },
              firstSubmittedAt: { $min: '$submittedAt' },
              lastSubmittedAt: { $max: '$submittedAt' },
            },
          },
          {
            $project: {
              _id: 0,
              total: 1,
              suspicious: 1,
              genuine: 1,
              withFile: 1,
              hospitals: { $size: '$hospitals' },
              districts: { $size: '$districts' },
              teams: { $size: '$teams' },
              avgTurnaround: { $round: ['$avgTurnaround', 1] },
              firstSubmittedAt: 1,
              lastSubmittedAt: 1,
            },
          },
        ],
        byDistrict: [...breakdown('$hospital.district', '$hospital.district'), { $sort: { total: -1, label: 1 } }],
        byTeam: [...breakdown('$team._id', '$team.teamName'), { $sort: { total: -1, label: 1 } }],
        byMonth: [
          ...breakdown({ $dateToString: { format: '%Y-%m', date: '$submittedAt', timezone: 'Asia/Kolkata' } }, { $dateToString: { format: '%Y-%m', date: '$submittedAt', timezone: 'Asia/Kolkata' } }),
          { $sort: { _id: -1 } },
          { $limit: 24 },
        ],
        byAuditType: [...breakdown('$auditType', '$auditType'), { $sort: { total: -1 } }],
      },
    },
  ]).allowDiskUse(true);

  const summary = result.summary[0] || { total: 0, suspicious: 0, genuine: 0, withFile: 0, hospitals: 0, districts: 0, teams: 0, avgTurnaround: null };
  const roundBreakdown = (items) => items.map((item) => ({ key: item._id ?? null, label: item.label || 'Unspecified', total: item.total, suspicious: item.suspicious, genuine: item.genuine, avgTurnaround: item.avgTurnaround == null ? null : Math.round(item.avgTurnaround * 10) / 10 }));

  return res.status(200).json({
    success: true,
    page,
    limit,
    total: summary.total,
    pages: Math.ceil(summary.total / limit),
    rows: result.rows,
    summary,
    breakdowns: {
      district: roundBreakdown(result.byDistrict),
      team: roundBreakdown(result.byTeam),
      month: roundBreakdown(result.byMonth),
      auditType: roundBreakdown(result.byAuditType),
    },
  });
};

// GET /api/v1/reports/filters
const getReportFilters = async (req, res) => {
  const [result] = await Audit.aggregate([
    { $match: { status: 'SUBMITTED' } },
    { $lookup: { from: 'hospitals', localField: 'hospital', foreignField: '_id', as: 'hospital' } },
    { $unwind: { path: '$hospital', preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: 'assignments',
        let: { auditId: '$_id' },
        pipeline: [{ $match: { $expr: { $eq: ['$audit', '$$auditId'] }, status: { $nin: ['REASSIGNED', 'CANCELLED'] } } }, { $limit: 1 }],
        as: 'assignment',
      },
    },
    { $unwind: { path: '$assignment', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: 'teams', localField: 'assignment.team', foreignField: '_id', as: 'team' } },
    { $unwind: { path: '$team', preserveNullAndEmptyArrays: true } },
    {
      $group: {
        _id: null,
        districts: { $addToSet: '$hospital.district' },
        states: { $addToSet: '$hospital.state' },
        auditTypes: { $addToSet: '$auditType' },
        priorities: { $addToSet: '$priority' },
        teams: { $addToSet: { _id: '$team._id', teamName: '$team.teamName' } },
      },
    },
  ]);
  const clean = (values) => (values || []).filter(Boolean).sort((a, b) => String(a).localeCompare(String(b)));
  return res.status(200).json({
    success: true,
    filters: {
      districts: clean(result?.districts),
      states: clean(result?.states),
      auditTypes: clean(result?.auditTypes),
      priorities: clean(result?.priorities),
      teams: (result?.teams || []).filter((team) => team._id).sort((a, b) => String(a.teamName).localeCompare(String(b.teamName))),
    },
  });
};

// GET /api/v1/reports/export
const exportReports = async (req, res) => {
  const sortField = SORT_FIELDS[req.query.sortBy] || 'submittedAt';
  const sortDir = req.query.sortOrder === 'asc' ? 1 : -1;
  const rows = await Audit.aggregate([
    ...basePipeline(),
    { $match: buildFilters(req.query) },
    { $sort: { [sortField]: sortDir, _id: -1 } },
    { $limit: 50000 },
    { $project: rowProjection },
  ]).allowDiskUse(true);

  const fmtDate = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '');
  const fmtDateTime = (value) => (value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '');
  const assessment = (row) => (row.isSuspicious === true ? 'Suspicious' : row.isSuspicious === false ? 'Genuine' : 'Not recorded');

  const sheetRows = rows.map((row, index) => ({
    'S.No': index + 1,
    'Audit Number': row.auditNumber,
    'Submitted On': fmtDateTime(row.submittedAt),
    'Assessment': assessment(row),
    'Assessment Remarks': row.suspicionRemarks || '',
    'Hospital': row.hospital?.facilityName || '',
    'Facility ID': row.hospital?.facilityId || '',
    'Hospital Type': row.hospital?.hospitalType || row.hospital?.facilityType || '',
    'District': row.hospital?.district || '',
    'State': row.hospital?.state || '',
    'Beds': row.hospital?.totalBedStrength ?? '',
    'Nodal Officer': row.hospital?.nodalOfficerName || '',
    'Nodal Officer Phone': row.hospital?.nodalOfficerNumber || '',
    'Audit Type': row.auditType || '',
    'Priority': row.priority || '',
    'Reason': row.reason || '',
    'Team': row.team?.teamName || '',
    'Team Lead': row.teamLead || '',
    'Submitted By': row.submittedBy || '',
    'Audit Created': fmtDate(row.createdAt),
    'Target Assigned': fmtDate(row.targetDate),
    'Assigned On': fmtDate(row.assignedAt),
    'Accepted On': fmtDate(row.acknowledgedAt),
    'Audit Started': fmtDate(row.startedAt),
    'Turnaround (days)': row.turnaroundDays ?? '',
    'Report File': row.uploadedFile?.originalName || '',
  }));

  const workbook = XLSX.utils.book_new();
  const reportsSheet = XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ 'Audit Number': 'No reports match the selected filters' }]);
  reportsSheet['!cols'] = Object.keys(sheetRows[0] || { a: 1 }).map((key) => ({ wch: Math.min(Math.max(key.length + 2, ...sheetRows.slice(0, 200).map((row) => String(row[key] ?? '').length + 1)), 48) }));
  XLSX.utils.book_append_sheet(workbook, reportsSheet, 'Reports');

  const byDistrict = new Map();
  rows.forEach((row) => {
    const key = row.hospital?.district || 'Unspecified';
    const entry = byDistrict.get(key) || { District: key, 'Total Reports': 0, Suspicious: 0, Genuine: 0 };
    entry['Total Reports'] += 1;
    if (row.isSuspicious === true) entry.Suspicious += 1;
    if (row.isSuspicious === false) entry.Genuine += 1;
    byDistrict.set(key, entry);
  });
  const districtRows = [...byDistrict.values()].sort((a, b) => b['Total Reports'] - a['Total Reports'])
    .map((entry) => ({ ...entry, 'Suspicious %': entry['Total Reports'] ? Math.round((entry.Suspicious / entry['Total Reports']) * 1000) / 10 : 0 }));
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(districtRows.length ? districtRows : [{ District: '-' }]), 'By District');

  const filterLabels = { search: 'Search', from: 'Submitted from', to: 'Submitted to', district: 'District', state: 'State', team: 'Team (id)', assessment: 'Assessment', auditType: 'Audit type', priority: 'Priority', hasFile: 'Report file attached' };
  const filterRows = [
    { Field: 'Generated at', Value: fmtDateTime(new Date()) },
    { Field: 'Generated by', Value: req.user?.name || '' },
    { Field: 'Rows', Value: rows.length },
    ...Object.entries(filterLabels).filter(([key]) => req.query[key]).map(([key, label]) => ({ Field: label, Value: String(req.query[key]) })),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(filterRows), 'Filters');

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="ams-reports-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  return res.send(buffer);
};

module.exports = { listReports, getReportFilters, exportReports };
