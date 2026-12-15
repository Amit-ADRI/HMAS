const Hospital = require('../models/Hospital');
const { escapeRegex } = require('../utils/regex');
const Audit = require('../models/Audit');
const Assignment = require('../models/Assignment');
const { hospitalsAtYearlyLimit } = require('../utils/auditRules');
const { logAction } = require('../utils/auditLogger');
const AuditLog = require('../models/AuditLog');
const { HISTORY_FIELDS, diffHospital, historyEntry, writeHistory } = require('../utils/hospitalHistory');

// Generate a facility ID from state and district
const generateFacilityId = async (state, district) => {
  const stateCode = (state || 'XX').replace(/\s+/g, '').substring(0, 3).toUpperCase();
  const distCode = (district || 'XXX').replace(/\s+/g, '').substring(0, 3).toUpperCase();
  const prefix = `${stateCode}-${distCode}-H-`;

  const latest = await Hospital.findOne(
    { facilityId: { $regex: `^${prefix}` } },
    { facilityId: 1 },
    { sort: { facilityId: -1 } }
  );

  let seq = 1;
  if (latest && latest.facilityId) {
    const parts = latest.facilityId.split('-');
    const lastSeq = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(lastSeq)) seq = lastSeq + 1;
  }

  return `${prefix}${String(seq).padStart(4, '0')}`;
};

// GET /api/v1/hospitals
const getHospitals = async (req, res) => {
  const {
    search,
    state,
    district,
    facilityType,
    hospitalType,
    riskCategory,
    isActive,
    page = 1,
    limit = 20,
    sortBy = 'createdAt',
    sortOrder = 'desc',
  } = req.query;

  const filter = {};

  if (isActive !== undefined) filter.isActive = isActive === 'true';
  if (state) filter.state = { $regex: escapeRegex(state), $options: 'i' };
  if (district) filter.district = { $regex: escapeRegex(district), $options: 'i' };
  if (facilityType) filter.facilityType = facilityType;
  if (hospitalType) filter.hospitalType = hospitalType;
  if (riskCategory) filter.riskCategory = riskCategory;
  // auditable=true: leave out hospitals that already reached the yearly audit limit (audit creation page).
  if (req.query.auditable === 'true') filter._id = { $nin: await hospitalsAtYearlyLimit() };

  if (req.query.speciality) filter.specialities = { $regex: escapeRegex(req.query.speciality), $options: 'i' };

  if (search) {
    filter.$or = [
      { facilityId: { $regex: escapeRegex(search), $options: 'i' } },
      { facilityName: { $regex: escapeRegex(search), $options: 'i' } },
      { district: { $regex: escapeRegex(search), $options: 'i' } },
      { nodalOfficerName: { $regex: escapeRegex(search), $options: 'i' } },
      { specialities: { $regex: escapeRegex(search), $options: 'i' } },
    ];
  }

  const sortDir = sortOrder === 'asc' ? 1 : -1;
  const skip = (parseInt(page) - 1) * parseInt(limit);

  const [hospitals, total] = await Promise.all([
    Hospital.find(filter)
      .sort({ [sortBy]: sortDir })
      .skip(skip)
      .limit(parseInt(limit)),
    Hospital.countDocuments(filter),
  ]);

  return res.status(200).json({
    success: true,
    total,
    page: parseInt(page),
    pages: Math.ceil(total / parseInt(limit)),
    hospitals,
  });
};

// GET /api/v1/hospitals/:id
const getHospital = async (req, res) => {
  const { id } = req.params;

  // Support lookup by MongoDB _id or facilityId
  const hospital = await Hospital.findOne({
    $or: [
      { _id: id.match(/^[a-fA-F0-9]{24}$/) ? id : null },
      { facilityId: id },
    ],
  });

  if (!hospital) {
    return res.status(404).json({ success: false, message: 'Hospital not found.' });
  }

  return res.status(200).json({ success: true, hospital });
};

// POST /api/v1/hospitals  (admin only)
const createHospital = async (req, res) => {
  // Auto-generate facilityId if not provided
  if (!req.body.facilityId) {
    req.body.facilityId = await generateFacilityId(req.body.state, req.body.district);
  }

  const hospital = await Hospital.create({
    ...req.body,
    source: 'MANUAL',
  });

  await logAction({
    userId: req.user._id,
    userRole: req.user.role,
    action: 'HOSPITAL_CREATED',
    entity: 'Hospital',
    entityId: hospital._id,
    newValue: { facilityId: hospital.facilityId, facilityName: hospital.facilityName, district: hospital.district },
    reason: 'Added manually',
    req,
  });

  return res.status(201).json({ success: true, message: 'Hospital created.', hospital });
};

// PUT /api/v1/hospitals/:id  (admin only)
const updateHospital = async (req, res) => {
  const { id } = req.params;

  const hospital = await Hospital.findById(id);
  if (!hospital) {
    return res.status(404).json({ success: false, message: 'Hospital not found.' });
  }

  const immutableFields = ['facilityId', '_id', 'importBatchId', 'importedBy', 'importedAt', 'source'];
  const oldValue = hospital.toObject();

  immutableFields.forEach((f) => delete req.body[f]);

  Object.assign(hospital, req.body);
  await hospital.save();

  // Hospital history: every field that actually changed, old -> new.
  const diff = diffHospital(oldValue, hospital.toObject());
  if (diff) await writeHistory([historyEntry({ req, hospitalId: hospital._id, action: 'HOSPITAL_UPDATED', diff, how: 'Edited' })]);

  return res.status(200).json({ success: true, message: 'Hospital updated.', hospital });
};

// DELETE /api/v1/hospitals/:id  (soft delete, admin only)
const deleteHospital = async (req, res) => {
  const { id } = req.params;

  const hospital = await Hospital.findById(id);
  if (!hospital) {
    return res.status(404).json({ success: false, message: 'Hospital not found.' });
  }

  hospital.isActive = false;
  await hospital.save();

  await logAction({
    userId: req.user._id,
    userRole: req.user.role,
    action: 'HOSPITAL_DEACTIVATED',
    entity: 'Hospital',
    entityId: hospital._id,
    oldValue: { isActive: 'Yes' },
    newValue: { isActive: 'No' },
    reason: 'Deactivated',
    req,
  });

  return res.status(200).json({ success: true, message: 'Hospital deactivated.' });
};

// GET /api/v1/hospitals/:id/audits
const getHospitalAuditHistory = async (req, res) => {
  const { id } = req.params;
  const { page = 1, limit = 10 } = req.query;

  const hospital = await Hospital.findById(id);
  if (!hospital) {
    return res.status(404).json({ success: false, message: 'Hospital not found.' });
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const [audits, total] = await Promise.all([
    Audit.find({ hospital: id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('createdBy', 'name email')
      .lean(),
    Audit.countDocuments({ hospital: id }),
  ]);

  // Attach the team currently responsible for each audit (latest assignment that was not moved away).
  const assignments = await Assignment.find({ audit: { $in: audits.map((a) => a._id) }, status: { $ne: 'REASSIGNED' } })
    .sort({ createdAt: -1 })
    .populate('team', 'teamName')
    .select('audit team status assignmentId expectedAuditDate')
    .lean();
  const byAudit = new Map();
  assignments.forEach((asg) => { const key = String(asg.audit); if (!byAudit.has(key)) byAudit.set(key, asg); });
  audits.forEach((audit) => { audit.assignment = byAudit.get(String(audit._id)) || null; });

  return res.status(200).json({
    success: true,
    total,
    page: parseInt(page),
    pages: Math.ceil(total / parseInt(limit)),
    audits,
  });
};

// POST /api/v1/hospitals/bulk  (admin only)
const bulkOperation = async (req, res) => {
  const { hospitalIds, operation, value } = req.body;

  if (!hospitalIds || !Array.isArray(hospitalIds) || hospitalIds.length === 0) {
    return res.status(400).json({ success: false, message: 'hospitalIds array is required.' });
  }

  const VALID_OPERATIONS = ['setStatus', 'setRiskCategory'];
  if (!VALID_OPERATIONS.includes(operation)) {
    return res.status(400).json({ success: false, message: `Invalid operation. Valid: ${VALID_OPERATIONS.join(', ')}` });
  }

  let updateField = {};
  if (operation === 'setStatus') updateField = { isActive: value === true || value === 'true' };
  if (operation === 'setRiskCategory') updateField = { riskCategory: value };

  const before = await Hospital.find({ _id: { $in: hospitalIds } }).lean();
  const result = await Hospital.updateMany(
    { _id: { $in: hospitalIds } },
    { $set: updateField }
  );
  // Hospital history: one entry per hospital that changed.
  await writeHistory(before
    .map((doc) => ({ doc, diff: diffHospital(doc, { ...doc, ...updateField }) }))
    .filter(({ diff }) => diff)
    .map(({ doc, diff }) => historyEntry({ req, hospitalId: doc._id, action: 'HOSPITAL_UPDATED', diff, how: 'Bulk action' })));

  await logAction({
    userId: req.user._id,
    userRole: req.user.role,
    action: 'HOSPITAL_BULK_UPDATE',
    entity: 'Hospital',
    newValue: { operation, value, count: result.modifiedCount },
    req,
  });

  return res.status(200).json({
    success: true,
    message: `Bulk operation '${operation}' applied to ${result.modifiedCount} hospital(s).`,
    modifiedCount: result.modifiedCount,
  });
};

// GET /api/v1/hospitals/:id/history  (admin only)
// One timeline for the hospital: changes to its details (who, when, how: edit / import / bulk action,
// field by field) and every audit's lifecycle (created, assigned, reassigned, accepted, started,
// submitted with result, on hold, resumed, cancelled). Newest first.
const getHospitalHistory = async (req, res) => {
  const { id } = req.params;
  const hospital = await Hospital.findById(id).lean();
  if (!hospital) return res.status(404).json({ success: false, message: 'Hospital not found.' });

  const parse = (value) => { try { return value ? JSON.parse(value) : {}; } catch { return {}; } };
  const events = [];

  // 1. Details: hospital history entries.
  const logs = await AuditLog.find({ entity: 'Hospital', entityId: hospital._id })
    .sort({ timestamp: -1 }).limit(1000).populate('userId', 'name role').lean();
  const DETAIL_TITLES = { HOSPITAL_CREATED: 'Hospital added', HOSPITAL_UPDATED: 'Details changed', HOSPITAL_DEACTIVATED: 'Hospital deactivated' };
  logs.forEach((log) => {
    const from = parse(log.oldValue);
    const to = parse(log.newValue);
    let changes = [];
    if (log.action === 'HOSPITAL_CREATED') {
      changes = ['facilityId', 'facilityName', 'district'].filter((field) => to[field]).map((field) => ({ field, label: field === 'facilityId' ? 'Facility ID' : HISTORY_FIELDS[field], to: String(to[field]) }));
    } else {
      changes = Object.keys(to)
        .filter((field) => String(from[field] ?? '') !== String(to[field] ?? ''))
        .map((field) => ({ field, label: HISTORY_FIELDS[field] || field, from: from[field] === true ? 'Yes' : from[field] === false ? 'No' : String(from[field] ?? ''), to: to[field] === true ? 'Yes' : to[field] === false ? 'No' : String(to[field] ?? '') }));
      if (!changes.length) return; // older entries logged unchanged values
    }
    events.push({ at: log.timestamp, kind: 'details', action: log.action, title: DETAIL_TITLES[log.action] || 'Hospital updated', how: log.reason || null, by: log.userId?.name || (log.userRole === 'SYSTEM' ? 'External API' : null), changes });
  });
  // Hospitals added before history was kept still get their starting point.
  if (!logs.some((log) => log.action === 'HOSPITAL_CREATED')) {
    events.push({ at: hospital.createdAt, kind: 'details', action: 'HOSPITAL_CREATED', title: 'Hospital added', how: hospital.source === 'IMPORT' ? 'Imported' : hospital.source === 'MANUAL' ? 'Added manually' : hospital.source === 'API' ? 'Received via API' : null, by: null, changes: [] });
  }

  // 2. Audits: lifecycle from each audit's status history; teams from its assignments.
  const audits = await Audit.find({ hospital: hospital._id })
    .select('auditNumber auditType targetDate reason status statusHistory isSuspicious suspicionRemarks showCause')
    .populate('statusHistory.changedBy', 'name')
    .populate('showCause.sentBy', 'name')
    .lean();
  const assignments = await Assignment.find({ audit: { $in: audits.map((audit) => audit._id) } })
    .select('audit team assignedAt expectedAuditDate reassignmentHistory')
    .populate('team', 'teamName')
    .populate('reassignmentHistory.fromTeam', 'teamName')
    .populate('reassignmentHistory.toTeam', 'teamName')
    .sort({ assignedAt: 1 })
    .lean();

  audits.forEach((audit) => {
    const mine = assignments.filter((asg) => String(asg.audit) === String(audit._id));
    const teamAt = (when) => [...mine].reverse().find((asg) => new Date(asg.assignedAt) <= new Date(new Date(when).getTime() + 10000))?.team?.teamName || null;
    const moves = mine.flatMap((asg) => asg.reassignmentHistory || []).sort((x, y) => new Date(x.approvedAt || x.requestedAt) - new Date(y.approvedAt || y.requestedAt));
    let handovers = 0;
    const base = { kind: 'audit', auditId: audit._id, auditNumber: audit.auditNumber, auditType: audit.auditType };

    (audit.statusHistory || []).forEach((entry) => {
      const at = entry.changedAt;
      const viaApi = entry.reason === 'Received via API';
      const by = entry.changedBy?.name || (viaApi ? 'External API' : null);
      const team = teamAt(at);
      let title; let detail = entry.reason || null;
      if (/^Migrated:/.test(entry.reason || '')) return; // data-migration housekeeping, not a real event
      if (entry.reason === 'Resumed from hold') { events.push({ ...base, at, action: 'RESUMED', title: 'Audit resumed', detail: null, by, team }); return; }
      switch (entry.status) {
        case 'PLANNED': title = viaApi ? 'Audit received via API' : 'Audit created'; detail = [audit.auditType, audit.targetDate && `target ${new Date(audit.targetDate).toISOString().slice(0, 10)}`].filter(Boolean).join(' · '); break;
        case 'AWAITING_ACKNOWLEDGEMENT': {
          // In order: the first hand-over is the original assignment, each later one the next reassignment.
          const move = handovers++ > 0 ? moves[handovers - 2] : null;
          if (move) { title = `Reassigned from ${move.fromTeam?.teamName || '?'} to ${move.toTeam?.teamName || '?'}`; detail = move.reason || null; } else { const first = mine[0]?.team?.teamName || team; title = first ? `Assigned to ${first}` : 'Assigned to a team'; }
          break;
        }
        case 'ACCEPTED': title = team ? `Accepted by ${team}` : 'Accepted by the team'; break;
        case 'SCHEDULED': title = 'Visit scheduled'; break;
        case 'IN_PROGRESS': title = 'Audit started'; break;
        case 'COMPLETED': title = 'Audit completed'; break;
        case 'SUBMITTED': title = `Report submitted${audit.isSuspicious === true ? ' — Suspicious' : audit.isSuspicious === false ? ' — Genuine' : ''}`; detail = audit.isSuspicious ? audit.suspicionRemarks || null : null; break;
        case 'ON_HOLD': title = 'Put on hold'; break;
        case 'APPROVED': title = 'Report approved'; break; // earlier review workflow
        case 'CLOSED': title = 'Audit closed'; break; // earlier review workflow
        case 'CANCELLED': title = 'Audit cancelled'; break;
        default: title = entry.status.charAt(0) + entry.status.slice(1).toLowerCase().replace(/_/g, ' ');
      }
      events.push({ ...base, at, action: entry.status, title, detail, by, team });
    });
    if (audit.showCause?.recordId) {
      const sc = audit.showCause;
      events.push({ ...base, at: sc.sentAt, action: 'SENT_TO_SHOW_CAUSE', title: `Sent to Show Cause — letter ${sc.letterNumber}`, detail: sc.replyDueBy ? `Reply due ${sc.replyDueBy}` : null, by: sc.sentBy?.name || null, team: null });
    }
  });

  events.sort((a, b) => new Date(b.at) - new Date(a.at));
  const audited = audits.filter((audit) => audit.status === 'SUBMITTED');
  return res.status(200).json({
    success: true,
    summary: {
      totalAudits: audits.length,
      submitted: audited.length,
      suspicious: audited.filter((audit) => audit.isSuspicious).length,
      cancelled: audits.filter((audit) => audit.status === 'CANCELLED').length,
      detailChanges: events.filter((event) => event.kind === 'details' && event.action === 'HOSPITAL_UPDATED').length,
    },
    events,
  });
};

module.exports = {
  getHospitals,
  getHospital,
  createHospital,
  updateHospital,
  deleteHospital,
  getHospitalAuditHistory,
  getHospitalHistory,
  bulkOperation,
  generateFacilityId,
};
