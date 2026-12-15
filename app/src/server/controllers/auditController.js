const Audit = require('../models/Audit');
const { escapeRegex } = require('../utils/regex');
const Hospital = require('../models/Hospital');
const Assignment = require('../models/Assignment');
const AuditSchedule = require('../models/AuditSchedule');
const Finding = require('../models/Finding');
const Evidence = require('../models/Evidence');
const AuditReport = require('../models/AuditReport');
const AuditResponse = require('../models/AuditResponse');
const PDFDocument = require('pdfkit');
const { generateAuditNumber } = require('../utils/generateId');
const { logAction } = require('../utils/auditLogger');
const { isValidDate, isBeforeToday, istDay } = require('../utils/dates');
const { overdueFilter, MAX_AUDITS_PER_HOSPITAL_PER_YEAR, currentYearIst, yearCreatedFilter } = require('../utils/auditRules');

// Statuses in which the audit type may still change: before the order PDF and email go to a team.
const TYPE_EDITABLE_STATUSES = ['PLANNED', 'UNASSIGNED'];

// GET /api/v1/audits
const getAudits = async (req, res) => {
  const {
    status,
    hospital,
    auditType,
    batchId,
    fromDate,
    toDate,
    search,
    page = 1,
    limit = 20,
    sortBy = 'createdAt',
    sortOrder = 'desc',
  } = req.query;

  const filter = {};

  if (status === 'overdue') {
    // Same rule as the dashboard "Overdue" tile.
    Object.assign(filter, overdueFilter());
  } else if (status) {
    const statuses = status.split(',').map((s) => s.trim());
    filter.status = statuses.length === 1 ? statuses[0] : { $in: statuses };
  }
  if (hospital) filter.hospital = hospital;
  if (auditType) filter.auditType = auditType;
  if (batchId) filter.auditBatchId = batchId;

  if (fromDate || toDate) {
    filter.createdAt = {};
    // Whole days in India time; the "to" day is included.
    if (fromDate) filter.createdAt.$gte = new Date(`${istDay(fromDate)}T00:00:00+05:30`);
    if (toDate) filter.createdAt.$lte = new Date(`${istDay(toDate)}T23:59:59.999+05:30`);
  }

  if (search) {
    filter.$or = [
      { auditNumber: { $regex: escapeRegex(search), $options: 'i' } },
    ];
  }

  // Team leads can only see their team's audits
  if (req.user.role === 'TEAM_LEAD') {
    const Team = require('../models/Team');
    const team = await Team.findOne({ teamLead: req.user._id, isActive: true });
    if (team) {
      const assignments = await Assignment.find({ team: team._id, status: { $nin: ['REASSIGNED', 'CANCELLED'] } }).distinct('audit');
      filter._id = { $in: assignments };
    } else {
      // No team — return empty
      return res.status(200).json({ success: true, total: 0, page: 1, pages: 0, audits: [] });
    }
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const sortDir = sortOrder === 'asc' ? 1 : -1;

  const [audits, total] = await Promise.all([
    Audit.find(filter)
      .populate('hospital', 'facilityId facilityName district state')
      .populate('createdBy', 'name email')
      .sort({ [sortBy]: sortDir })
      .skip(skip)
      .limit(parseInt(limit)),
    Audit.countDocuments(filter),
  ]);

  // Attach the current team so the admin list and exports reflect operational ownership.
  let assignmentByAudit = new Map();
  let reportByAudit = new Map();
  if (req.user.role === 'ADMIN' && audits.length) {
    const [assignments, reports] = await Promise.all([
      Assignment.find({ audit: { $in: audits.map((audit) => audit._id) }, status: { $nin: ['REASSIGNED', 'CANCELLED'] } })
        .populate('team', 'teamId teamName')
        .select('audit team'),
      AuditReport.find({ audit: { $in: audits.map((audit) => audit._id) } }).select('audit currentVersion currentStatus submittedAt uploadedFile'),
    ]);
    assignmentByAudit = new Map(assignments.map((assignment) => [assignment.audit.toString(), assignment]));
    reportByAudit = new Map(reports.map((report) => [report.audit.toString(), report]));
  }
  if (req.user.role === 'TEAM_LEAD' && audits.length) {
    const reports = await AuditReport.find({ audit: { $in: audits.map((audit) => audit._id) } }).select('audit currentVersion currentStatus submittedAt uploadedFile');
    reportByAudit = new Map(reports.map((report) => [report.audit.toString(), report]));
  }

  return res.status(200).json({
    success: true,
    total,
    page: parseInt(page),
    pages: Math.ceil(total / parseInt(limit)),
    audits: audits.map((audit) => ({ ...audit.toObject(), currentAssignment: assignmentByAudit.get(audit._id.toString()) || null, report: reportByAudit.get(audit._id.toString()) || null })),
  });
};

// GET /api/v1/audits/batches (admin only)
const getAuditBatches = async (req, res) => {
  const audits = await Audit.find({ auditBatchId: { $exists: true, $ne: null } })
    .populate('hospital', 'facilityName district state')
    .sort({ createdAt: -1 });
  const assignments = await Assignment.find({ audit: { $in: audits.map((audit) => audit._id) }, status: { $nin: ['REASSIGNED', 'CANCELLED'] } }).populate('team', 'teamName');
  const assignmentMap = new Map(assignments.map((assignment) => [assignment.audit.toString(), assignment]));
  const batches = new Map();
  audits.forEach((audit) => {
    const key = audit.auditBatchId;
    if (!batches.has(key)) batches.set(key, { batchId: key, createdAt: audit.createdAt, auditType: audit.auditType, hospitals: [], statusCounts: {}, assignedCount: 0, completedCount: 0 });
    const batch = batches.get(key); const assignment = assignmentMap.get(audit._id.toString());
    batch.hospitals.push({ auditId: audit._id, auditNumber: audit.auditNumber, hospital: audit.hospital, status: audit.status, team: assignment?.team || null });
    batch.statusCounts[audit.status] = (batch.statusCounts[audit.status] || 0) + 1;
    if (assignment) batch.assignedCount += 1;
    if (audit.status === 'SUBMITTED') batch.completedCount += 1;
  });
  return res.status(200).json({ success: true, batches: [...batches.values()] });
};

// GET /api/v1/audits/:id
const getAudit = async (req, res) => {
  const audit = await Audit.findById(req.params.id)
    .populate('hospital')
    .populate('createdBy', 'name email role')
    .populate('showCause.sentBy', 'name');

  if (!audit) {
    return res.status(404).json({ success: false, message: 'Audit not found.' });
  }

  if (req.user.role === 'TEAM_LEAD') {
    const Team = require('../models/Team');
    const team = await Team.findOne({ teamLead: req.user._id, isActive: true });
    const isAssigned = team && await Assignment.exists({ audit: audit._id, team: team._id, status: { $nin: ['REASSIGNED', 'CANCELLED'] } });
    if (!isAssigned) return res.status(403).json({ success: false, message: 'Not authorized to view this audit.' });
  }

  const [assignment, schedule, findings, evidence, report, checklist] = await Promise.all([
    Assignment.findOne({ audit: audit._id, status: { $nin: ['REASSIGNED', 'CANCELLED'] } })
      .populate({ path: 'team', select: 'teamId teamName teamLeadEmail teamLead', populate: { path: 'teamLead', select: 'name email' } })
      .populate('assignedBy', 'name email')
      .populate('acknowledgedBy', 'name email'),
    // The current schedule: rescheduled and cancelled entries are history.
    AuditSchedule.findOne({ audit: audit._id, status: 'SCHEDULED' }).sort({ createdAt: -1 }),
    Finding.find({ audit: audit._id }).populate('createdBy', 'name'),
    Evidence.find({ audit: audit._id }).populate('uploadedBy', 'name email').sort({ uploadedAt: -1 }),
    AuditReport.findOne({ audit: audit._id })
      .populate('versions.submittedBy', 'name email')
      .populate('submittedBy', 'name email'),
    AuditResponse.findOne({ audit: audit._id }).populate('template'),
  ]);

  return res.status(200).json({
    success: true,
    audit,
    assignment: assignment || null,
    schedule: schedule || null,
    findings,
    evidence: evidence.map((item) => ({ ...item.toObject(), downloadUrl: `/api/v1/audits/${audit._id}/evidence/${item._id}/download` })),
    report: report || null,
    checklist: checklist ? { ...checklist.toObject(), template: checklist.templateSnapshot || checklist.template } : null,
  });
};

// POST /api/v1/audits/:id/assessment (team lead)
const saveAuditAssessment = async (req, res) => {
  const audit = await Audit.findById(req.params.id);
  if (!audit) return res.status(404).json({ success: false, message: 'Audit not found.' });
  if (!['IN_PROGRESS'].includes(audit.status)) return res.status(400).json({ success: false, message: 'Start the audit before saving the assessment.' });
  if (typeof req.body.isSuspicious !== 'boolean') return res.status(400).json({ success: false, message: 'isSuspicious must be true or false.' });
  audit.isSuspicious = req.body.isSuspicious;
  audit.suspicionRemarks = req.body.remarks || '';
  audit.activityTimeline.push({ action: 'SUSPICION_ASSESSMENT_RECORDED', performedBy: req.user._id, performedByRole: req.user.role, timestamp: new Date(), details: { isSuspicious: audit.isSuspicious, remarks: audit.suspicionRemarks } });
  await audit.save();
  return res.status(200).json({ success: true, message: 'Assessment saved.', audit });
};

// GET /api/v1/audits/:id/order-pdf
const downloadAuditOrderPdf = async (req, res) => {
  const audit = await Audit.findById(req.params.id).populate('hospital', 'facilityName facilityId district state address');
  if (!audit) return res.status(404).json({ success: false, message: 'Audit not found.' });
  const assignment = await Assignment.findOne({ audit: audit._id, status: { $nin: ['REASSIGNED', 'CANCELLED'] } })
    .populate({ path: 'team', select: 'teamName teamLead', populate: { path: 'teamLead', select: 'name email' } })
    .populate('assignedBy', 'name email')
    .populate('acknowledgedBy', 'name email');
  if (req.user.role === 'TEAM_LEAD' && assignment?.status !== 'ACCEPTED') {
    return res.status(403).json({ success: false, message: 'Accept the assignment before downloading the audit order.' });
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${audit.auditNumber.replace(/[^a-z0-9-_]/gi, '_')}-audit-order.pdf"`);
  const doc = new PDFDocument({ size: 'A4', margin: 54, info: { Title: `Audit Assignment Order ${audit.auditNumber}`, Author: 'AO BSSS' } }); doc.pipe(res);

  // Layout mirrors the on-screen "Audit Assignment Acceptance Form" so the two documents match.
  const INK = '#0f172a'; const MUTED = '#475569'; const FRAME = '#334155'; const RULE = '#e2e8f0'; const BOX = '#cbd5e1';
  const tz = { timeZone: 'Asia/Kolkata' };
  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { ...tz, day: '2-digit', month: 'short', year: 'numeric' }) : '-');
  const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { ...tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
  const hospital = audit.hospital || {};
  const leadName = assignment?.acknowledgedBy?.name || assignment?.team?.teamLead?.name || assignment?.team?.teamLead?.email;
  const issuedBy = assignment?.assignedBy?.name || assignment?.assignedBy?.email;
  const X = 58; const W = 479; const TOP = 40;

  // Header: AO BSSS left, form reference right, heavy rule underneath
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(18).text('AO BSSS', X, 58);
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text('Audit Management System', X, 80);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text('FORM: AUDIT ASSIGNMENT ORDER', X, 60, { width: W, align: 'right' });
  doc.font('Helvetica').fontSize(9).text(`Assignment No.: ${assignment?.assignmentId || '-'}`, X, 73, { width: W, align: 'right' });
  doc.text(`Issued: ${fmtDateTime(assignment?.assignedAt || audit.createdAt)}`, X, 86, { width: W, align: 'right' });
  doc.moveTo(X, 102).lineTo(X + W, 102).lineWidth(2).strokeColor(FRAME).stroke();

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('AUDIT ASSIGNMENT ORDER', X, 116, { width: W, align: 'center' });

  // Two-column field grid
  const fields = [
    ['Audit number', audit.auditNumber], ['Target assigned', fmtDate(audit.targetDate)],
    ['Hospital', hospital.facilityName], ['Facility ID', hospital.facilityId],
    ['District / State', [hospital.district, hospital.state || 'Bihar'].filter(Boolean).join(', ')], ['Hospital address', hospital.address],
    ['Audit type', audit.auditType], ['Assigned team', assignment?.team?.teamName],
    ['Team Lead', leadName], ['Assigned on', fmtDateTime(assignment?.assignedAt)],
    ['Acknowledgement deadline', fmtDateTime(assignment?.acknowledgementDeadline)], ['Expected audit date', fmtDate(assignment?.expectedAuditDate)],
    ['Issued by', issuedBy || 'AO BSSS'],
  ];
  const GAP = 24; const COL = (W - GAP) / 2; const LABEL_W = 92; const VALUE_W = COL - LABEL_W - 4;
  let y = 146;
  for (let i = 0; i < fields.length; i += 2) {
    const pair = fields.slice(i, i + 2);
    doc.font('Helvetica-Bold').fontSize(9.5);
    const h = Math.max(...pair.map(([label, value]) => Math.max(doc.heightOfString(String(value || '-'), { width: VALUE_W }), doc.font('Helvetica').fontSize(9).heightOfString(`${label}:`, { width: LABEL_W - 4 })))) + 10;
    pair.forEach(([label, value], col) => {
      const cx = X + col * (COL + GAP);
      doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(`${label}:`, cx, y + 5, { width: LABEL_W - 4 });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(String(value || '-'), cx + LABEL_W, y + 5, { width: VALUE_W });
      doc.moveTo(cx, y + h).lineTo(cx + COL, y + h).lineWidth(0.5).strokeColor(RULE).stroke();
    });
    y += h;
  }

  // Instructions box
  const instructions = audit.instructions || assignment?.instructions || audit.reason || `Conduct the ${audit.auditType === 'Beneficiary Live Audit' ? 'beneficiary live audit' : 'hospital audit'} and submit the suspicious/not-suspicious assessment by the end of the day.`;
  y += 16;
  doc.font('Helvetica').fontSize(10);
  const instrH = doc.heightOfString(instructions, { width: W - 20, lineGap: 2 });
  doc.rect(X, y, W, instrH + 34).lineWidth(0.75).strokeColor(BOX).stroke();
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('AUDIT PURPOSE / INSTRUCTIONS', X + 10, y + 9);
  doc.fillColor(INK).font('Helvetica').fontSize(10).text(instructions, X + 10, y + 23, { width: W - 20, lineGap: 2 });
  y += instrH + 34;

  // Order statement
  y += 18;
  doc.moveTo(X, y).lineTo(X + W, y).lineWidth(0.75).strokeColor(BOX).stroke();
  y += 12;
  const statement = `The team named above is hereby assigned to conduct the audit of the hospital mentioned in this order. The Team Lead${leadName ? `, ${leadName},` : ''} shall acknowledge this order before the acknowledgement deadline and complete the audit in accordance with the instructions above by the target assigned date.`;
  doc.fillColor(INK).font('Helvetica').fontSize(10).text(statement, X, y, { width: W, lineGap: 3 });
  y += doc.heightOfString(statement, { width: W, lineGap: 3 }) + 46;

  // Signature lines
  const acceptedAt = assignment?.acknowledgedAt;
  [[`Issued by: ${issuedBy || 'AO BSSS'}`, fmtDateTime(assignment?.assignedAt)], ['Acknowledgement:', acceptedAt ? fmtDateTime(acceptedAt) : 'Pending acceptance']].forEach(([line1, line2], col) => {
    const cx = X + col * (COL + GAP);
    doc.moveTo(cx, y).lineTo(cx + COL, y).lineWidth(0.75).strokeColor('#64748b').stroke();
    doc.fillColor(INK).font('Helvetica').fontSize(8.5).text(line1, cx, y + 5, { width: COL });
    doc.fillColor(MUTED).text(line2, cx, doc.y + 1, { width: COL });
  });
  y = doc.y + 24;

  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8).text('System-generated audit assignment order · AO BSSS', X, y, { width: W, align: 'center' });

  // Outer frame around the whole form
  doc.rect(TOP, TOP, 595 - TOP * 2, doc.y + 18 - TOP).lineWidth(2).strokeColor(FRAME).stroke();
  doc.end();
};

// POST /api/v1/audits  (admin only)
const createAudit = async (req, res) => {
  const { hospital: hospitalId, hospitalIds, auditType, reason, targetDate, instructions } = req.body;
  if (!Audit.AUDIT_TYPES.includes(auditType)) {
    return res.status(400).json({ success: false, message: `Audit type must be one of: ${Audit.AUDIT_TYPES.join(', ')}.` });
  }
  if (!isValidDate(targetDate)) {
    return res.status(400).json({ success: false, message: 'A valid target assigned date is required.' });
  }
  if (isBeforeToday(targetDate)) {
    return res.status(400).json({ success: false, message: 'Target assigned date cannot be in the past.' });
  }
  const requestedHospitalIds = Array.isArray(hospitalIds) && hospitalIds.length
    ? [...new Set(hospitalIds)]
    : hospitalId ? [hospitalId] : [];

  if (!requestedHospitalIds.length) {
    return res.status(400).json({ success: false, message: 'One hospital is required.' });
  }

  if (requestedHospitalIds.length > 1) {
    return res.status(400).json({ success: false, message: 'Create one audit for one hospital at a time.' });
  }

  const hospitals = await Hospital.find({ _id: { $in: requestedHospitalIds } });
  if (hospitals.length !== requestedHospitalIds.length) {
    return res.status(404).json({ success: false, message: 'One or more hospitals were not found.' });
  }
  const inactiveHospital = hospitals.find((hospital) => !hospital.isActive);
  if (inactiveHospital) return res.status(400).json({ success: false, message: `Cannot create audit for inactive hospital '${inactiveHospital.facilityName}'.` });

  // Yearly limit: at most MAX_AUDITS_PER_HOSPITAL_PER_YEAR audits per hospital per calendar year.
  const year = currentYearIst();
  for (const hospital of hospitals) {
    const auditsThisYear = await Audit.countDocuments({ hospital: hospital._id, ...yearCreatedFilter(year) });
    if (auditsThisYear >= MAX_AUDITS_PER_HOSPITAL_PER_YEAR) {
      return res.status(409).json({
        success: false,
        message: `${hospital.facilityName} has already been audited ${auditsThisYear} times in ${year}. A hospital can be audited at most ${MAX_AUDITS_PER_HOSPITAL_PER_YEAR} times in one year.`,
      });
    }
  }

  const audits = [];
  for (const hospital of hospitals) {
    const stateCode = (hospital.state || 'XX').replace(/\s+/g, '').substring(0, 3).toUpperCase();
    const districtCode = (hospital.district || 'XXX').replace(/\s+/g, '').substring(0, 3).toUpperCase();
    let audit;
    for (let attempt = 0; attempt < 3 && !audit; attempt += 1) {
      const auditNumber = await generateAuditNumber(stateCode, districtCode);
      try {
        audit = await Audit.create({
          auditNumber, hospital: hospital._id, auditType, reason, targetDate, instructions,
          status: 'PLANNED', createdBy: req.user._id,
          statusHistory: [{ status: 'PLANNED', changedBy: req.user._id, changedAt: new Date() }],
          activityTimeline: [{ action: 'AUDIT_CREATED', performedBy: req.user._id, performedByRole: req.user.role, timestamp: new Date(), details: { auditNumber, auditType, hospitalName: hospital.facilityName } }],
        });
      } catch (error) {
        if (error?.code !== 11000 || attempt === 2) throw error;
      }
    }
    audits.push(audit);
  }

  await Promise.all(audits.map((audit) => audit.populate(['hospital', 'createdBy'])));

  await logAction({
    userId: req.user._id,
    userRole: req.user.role,
    action: 'AUDIT_CREATED',
    entity: 'Audit',
    entityId: audits[0]._id,
    newValue: { auditNumbers: audits.map((audit) => audit.auditNumber), hospitalCount: audits.length },
    req,
  });

  return res.status(201).json({
    success: true,
    message: `${audits.length} audit(s) created.`,
    hospitalCount: audits.length,
    createdHospitalIds: audits.map((audit) => audit.hospital?._id?.toString() || audit.hospital?.toString()),
    audit: audits[0],
    audits,
  });
};

// PUT /api/v1/audits/:id  (admin only)
const updateAudit = async (req, res) => {
  const audit = await Audit.findById(req.params.id);
  if (!audit) {
    return res.status(404).json({ success: false, message: 'Audit not found.' });
  }

  // Once the team has started, the audit definition is frozen so every document stays consistent.
  const LOCKED_STATUSES = ['IN_PROGRESS', 'COMPLETED', 'SUBMITTED', 'CANCELLED'];
  if (LOCKED_STATUSES.includes(audit.status)) {
    return res.status(400).json({ success: false, message: `Cannot update audit in '${audit.status}' status.` });
  }

  const allowedFields = ['auditType', 'reason', 'targetDate', 'instructions'];
  if (req.body.auditType !== undefined && !Audit.AUDIT_TYPES.includes(req.body.auditType)) {
    return res.status(400).json({ success: false, message: `Audit type must be one of: ${Audit.AUDIT_TYPES.join(', ')}.` });
  }
  if (req.body.auditType !== undefined && req.body.auditType !== audit.auditType && !TYPE_EDITABLE_STATUSES.includes(audit.status)) {
    return res.status(400).json({ success: false, message: 'The audit type cannot change after the audit has been assigned to a team.' });
  }
  if (req.body.targetDate !== undefined && (!isValidDate(req.body.targetDate) || isBeforeToday(req.body.targetDate))) {
    return res.status(400).json({ success: false, message: 'Target assigned date must be a valid date that is not in the past.' });
  }
  const oldValue = {};
  const updates = {};

  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      oldValue[field] = audit[field];
      updates[field] = req.body[field];
      audit[field] = req.body[field];
    }
  }

  audit.activityTimeline.push({
    action: 'AUDIT_UPDATED',
    performedBy: req.user._id,
    performedByRole: req.user.role,
    timestamp: new Date(),
    details: { updatedFields: Object.keys(updates) },
  });

  await audit.save();

  await logAction({
    userId: req.user._id,
    userRole: req.user.role,
    action: 'AUDIT_UPDATED',
    entity: 'Audit',
    entityId: audit._id,
    oldValue,
    newValue: updates,
    req,
  });

  return res.status(200).json({ success: true, message: 'Audit updated.', audit });
};

// POST /api/v1/audits/:id/cancel  (admin only)
const cancelAudit = async (req, res) => {
  const { reason } = req.body;

  if (!reason || reason.trim().length < 10) {
    return res.status(400).json({ success: false, message: 'A reason (min 10 characters) is required to cancel an audit.' });
  }

  const audit = await Audit.findById(req.params.id);
  if (!audit) {
    return res.status(404).json({ success: false, message: 'Audit not found.' });
  }

  const NON_CANCELLABLE = ['CANCELLED', 'SUBMITTED'];
  if (NON_CANCELLABLE.includes(audit.status)) {
    return res.status(400).json({ success: false, message: `Audit in '${audit.status}' cannot be cancelled.` });
  }

  const oldStatus = audit.status;
  audit.status = 'CANCELLED';
  audit.statusHistory.push({ status: 'CANCELLED', changedBy: req.user._id, changedAt: new Date(), reason });
  audit.activityTimeline.push({
    action: 'AUDIT_CANCELLED',
    performedBy: req.user._id,
    performedByRole: req.user.role,
    timestamp: new Date(),
    details: { reason, previousStatus: oldStatus },
  });

  await audit.save();

  // Cancel active assignments
  const activeAssignment = await Assignment.findOne({ audit: audit._id, status: { $in: ['PENDING', 'ACCEPTED'] } });
  await AuditSchedule.updateMany({ audit: audit._id, status: 'SCHEDULED' }, { status: 'CANCELLED' });
  if (activeAssignment) {
    activeAssignment.status = 'CANCELLED';
    await activeAssignment.save();

    // Notify team lead
    const Team = require('../models/Team');
    const team = await Team.findById(activeAssignment.team);
    if (team && team.teamLead) {
      const { notifyAuditCancelled } = require('../utils/notificationService');
      await notifyAuditCancelled(team.teamLead, audit.auditNumber, reason, audit._id);
    }
  }

  await logAction({
    userId: req.user._id,
    userRole: req.user.role,
    action: 'AUDIT_CANCELLED',
    entity: 'Audit',
    entityId: audit._id,
    oldValue: { status: oldStatus },
    newValue: { status: 'CANCELLED' },
    reason,
    req,
  });

  return res.status(200).json({ success: true, message: 'Audit cancelled.', audit });
};

// POST /api/v1/audits/:id/hold  (admin only)
const holdAudit = async (req, res) => {
  const { reason } = req.body;

  if (!reason) {
    return res.status(400).json({ success: false, message: 'Reason is required to put audit on hold.' });
  }

  const audit = await Audit.findById(req.params.id);
  if (!audit) {
    return res.status(404).json({ success: false, message: 'Audit not found.' });
  }

  const HOLDABLE_STATUSES = ['PLANNED', 'UNASSIGNED', 'ASSIGNED', 'AWAITING_ACKNOWLEDGEMENT', 'ACCEPTED', 'SCHEDULED'];
  if (!HOLDABLE_STATUSES.includes(audit.status)) {
    return res.status(400).json({ success: false, message: `Audit in '${audit.status}' cannot be put on hold.` });
  }

  const oldStatus = audit.status;
  audit.status = 'ON_HOLD';
  audit.statusHistory.push({ status: 'ON_HOLD', changedBy: req.user._id, changedAt: new Date(), reason });
  audit.activityTimeline.push({
    action: 'AUDIT_ON_HOLD',
    performedBy: req.user._id,
    performedByRole: req.user.role,
    timestamp: new Date(),
    details: { reason, previousStatus: oldStatus },
  });

  await audit.save();

  return res.status(200).json({ success: true, message: 'Audit put on hold.', audit });
};

// POST /api/v1/audits/:id/resume  (admin only)
const resumeAudit = async (req, res) => {
  const audit = await Audit.findById(req.params.id);
  if (!audit) {
    return res.status(404).json({ success: false, message: 'Audit not found.' });
  }

  if (audit.status !== 'ON_HOLD') {
    return res.status(400).json({ success: false, message: 'Audit is not on hold.' });
  }

  // Determine the status to revert to based on assignment state
  const activeAssignment = await Assignment.findOne({
    audit: audit._id,
    status: { $in: ['PENDING', 'ACCEPTED'] },
  });

  let resumeStatus = 'PLANNED';
  if (activeAssignment) {
    resumeStatus = activeAssignment.status === 'ACCEPTED' ? 'ACCEPTED' : 'AWAITING_ACKNOWLEDGEMENT';
  }

  audit.status = resumeStatus;
  audit.statusHistory.push({ status: resumeStatus, changedBy: req.user._id, changedAt: new Date(), reason: 'Resumed from hold' });
  audit.activityTimeline.push({
    action: 'AUDIT_RESUMED',
    performedBy: req.user._id,
    performedByRole: req.user.role,
    timestamp: new Date(),
    details: { resumedToStatus: resumeStatus },
  });

  await audit.save();

  return res.status(200).json({ success: true, message: 'Audit resumed.', audit });
};

// GET /api/v1/audits/:id/timeline
const getAuditTimeline = async (req, res) => {
  const audit = await Audit.findById(req.params.id)
    .select('auditNumber activityTimeline statusHistory')
    .populate('activityTimeline.performedBy', 'name role');

  if (!audit) {
    return res.status(404).json({ success: false, message: 'Audit not found.' });
  }

  return res.status(200).json({
    success: true,
    auditNumber: audit.auditNumber,
    timeline: audit.activityTimeline,
    statusHistory: audit.statusHistory,
  });
};

module.exports = {
  getAudits,
  getAuditBatches,
  getAudit,
  saveAuditAssessment,
  downloadAuditOrderPdf,
  createAudit,
  updateAudit,
  cancelAudit,
  holdAudit,
  resumeAudit,
  getAuditTimeline,
};
