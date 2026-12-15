// Intake API: an external system sends a hospital and the audit it wants (type + date).
// The app creates one PLANNED audit, team not yet assigned; an admin opens it, assigns a team
// and the normal flow continues from there.
const Audit = require('../models/Audit');
const Hospital = require('../models/Hospital');
const User = require('../models/User');
const { escapeRegex } = require('../utils/regex');
const { generateAuditNumber } = require('../utils/generateId');
const { generateFacilityId } = require('./hospitalController');
const { logAction } = require('../utils/auditLogger');
const { createNotification } = require('../utils/notificationService');
const { HISTORY_FIELDS, diffHospital, historyEntry, writeHistory } = require('../utils/hospitalHistory');
const { isValidDate, isBeforeToday } = require('../utils/dates');
const { MAX_AUDITS_PER_HOSPITAL_PER_YEAR, currentYearIst, yearCreatedFilter } = require('../utils/auditRules');

const SOURCE_LABEL = 'Received via API';
const ACTOR = 'SYSTEM';

// Hospital fields the sender may fill in (everything shown in the hospital history, except the active flag).
const HOSPITAL_FIELDS = Object.keys(HISTORY_FIELDS).filter((field) => field !== 'isActive');
const NUMBER_FIELDS = ['totalBedStrength', 'latitude', 'longitude'];

const text = (value) => (typeof value === 'string' ? value.trim() : value === undefined || value === null ? '' : String(value).trim());
const isBlank = (value) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// Keep only the fields we know, with the types the model expects; drop empty values.
const cleanHospital = (input) => {
  const out = {};
  HOSPITAL_FIELDS.forEach((field) => {
    let value = input[field];
    if (isBlank(value)) return;
    if (NUMBER_FIELDS.includes(field)) {
      value = Number(value);
      if (!Number.isFinite(value)) return;
    } else if (field === 'specialities') {
      value = (Array.isArray(value) ? value : String(value).split(',')).map(text).filter(Boolean);
      if (!value.length) return;
    } else if (field === 'riskCategory') {
      value = text(value).toUpperCase();
      if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(value)) return;
    } else {
      value = text(value);
      if (!value) return;
    }
    out[field] = value;
  });
  return out;
};

const fail = (res, status, message, errors) => res.status(status).json({ success: false, message, ...(errors ? { errors } : {}) });

// POST /api/v1/intake/audits  (header x-api-key)
const receiveAudit = async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const input = body.hospital && typeof body.hospital === 'object' ? body.hospital : {};
  const facilityId = text(input.facilityId);
  const details = cleanHospital(input);
  const auditType = text(body.auditType);
  const auditDate = body.auditDate ?? body.targetDate;
  const externalRef = text(body.externalRef) || undefined;

  // 1. Validate everything up front and report all problems at once.
  const errors = [];
  if (!facilityId && !(details.facilityName && details.district)) {
    errors.push('hospital: send hospital.facilityId, or hospital.facilityName and hospital.district.');
  }
  if (!Audit.AUDIT_TYPES.includes(auditType)) errors.push(`auditType: must be one of ${Audit.AUDIT_TYPES.join(', ')}.`);
  if (!isValidDate(auditDate)) errors.push('auditDate: must be a valid date (YYYY-MM-DD).');
  else if (isBeforeToday(auditDate)) errors.push('auditDate: cannot be in the past.');
  if (externalRef && externalRef.length > 100) errors.push('externalRef: at most 100 characters.');
  if (errors.length) return fail(res, 400, 'Invalid request.', errors);

  // 2. Same sender reference again: return the audit already created for it (safe to retry).
  if (externalRef) {
    const existing = await Audit.findOne({ externalRef }).populate('hospital', 'facilityId facilityName district');
    if (existing) {
      return res.status(200).json({ success: true, duplicate: true, message: 'Audit already received for this externalRef.', audit: summary(existing, existing.hospital) });
    }
  }

  // 3. Find the hospital: by facility ID, else by name + district.
  let hospital = null;
  if (facilityId) hospital = await Hospital.findOne({ facilityId });
  if (!hospital && details.facilityName && details.district) {
    hospital = await Hospital.findOne({
      facilityName: { $regex: `^${escapeRegex(details.facilityName)}$`, $options: 'i' },
      district: { $regex: `^${escapeRegex(details.district)}$`, $options: 'i' },
    });
  }

  let hospitalCreated = false;
  if (hospital) {
    if (!hospital.isActive) return fail(res, 400, 'This hospital is inactive in AMS; an audit cannot be created for it.');
    // Fill in only details AMS does not have yet; what is already recorded is never overwritten.
    const before = hospital.toObject();
    const filled = Object.keys(details).filter((field) => isBlank(hospital[field]));
    if (filled.length) {
      filled.forEach((field) => { hospital[field] = details[field]; });
      await hospital.save();
      const diff = diffHospital(before, hospital.toObject());
      if (diff) await writeHistory([{ ...historyEntry({ req, hospitalId: hospital._id, action: 'HOSPITAL_UPDATED', diff, how: SOURCE_LABEL }), userRole: ACTOR }]);
    }
  } else {
    if (!details.facilityName || !details.district) {
      return fail(res, 404, `No hospital with facility ID ${facilityId} in AMS. To add it, also send hospital.facilityName and hospital.district.`);
    }
    try {
      hospital = await Hospital.create({
        ...details,
        facilityId: facilityId || await generateFacilityId('Bihar', details.district),
        source: 'API',
      });
    } catch (err) {
      if (err.name === 'ValidationError') return fail(res, 400, 'Invalid hospital details.', Object.values(err.errors).map((e) => e.message));
      throw err;
    }
    hospitalCreated = true;
    await logAction({
      userRole: ACTOR,
      action: 'HOSPITAL_CREATED',
      entity: 'Hospital',
      entityId: hospital._id,
      newValue: { facilityId: hospital.facilityId, facilityName: hospital.facilityName, district: hospital.district },
      reason: SOURCE_LABEL,
      req,
    });
  }

  // 4. Same yearly limit as audits created in the app.
  const yearCount = await Audit.countDocuments({ hospital: hospital._id, ...yearCreatedFilter(currentYearIst()) });
  if (yearCount >= MAX_AUDITS_PER_HOSPITAL_PER_YEAR) {
    return fail(res, 409, `${hospital.facilityName} already has ${MAX_AUDITS_PER_HOSPITAL_PER_YEAR} audits this year (the yearly limit).`);
  }

  // 5. Create the audit: PLANNED, no team yet.
  const stateCode = (hospital.state || 'XX').replace(/\s+/g, '').substring(0, 3).toUpperCase();
  const districtCode = (hospital.district || 'XXX').replace(/\s+/g, '').substring(0, 3).toUpperCase();
  const now = new Date();
  let audit;
  for (let attempt = 0; attempt < 3 && !audit; attempt += 1) {
    const auditNumber = await generateAuditNumber(stateCode, districtCode);
    try {
      audit = await Audit.create({
        auditNumber,
        hospital: hospital._id,
        auditType,
        targetDate: auditDate,
        reason: text(body.reason) || undefined,
        instructions: text(body.instructions) || undefined,
        status: 'PLANNED',
        source: 'API',
        externalRef,
        statusHistory: [{ status: 'PLANNED', changedAt: now, reason: SOURCE_LABEL }],
        activityTimeline: [{ action: 'AUDIT_CREATED', performedByRole: ACTOR, timestamp: now, details: { auditNumber, auditType, hospitalName: hospital.facilityName, source: 'API', externalRef } }],
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      // Two requests with the same externalRef at once: the other one won; return its audit.
      if (externalRef && err.keyPattern?.externalRef) {
        const existing = await Audit.findOne({ externalRef });
        if (existing) return res.status(200).json({ success: true, duplicate: true, message: 'Audit already received for this externalRef.', audit: summary(existing, hospital) });
      }
      // Otherwise the audit number clashed: try the next one.
    }
  }
  if (!audit) return fail(res, 503, 'Could not allocate an audit number, please retry.');

  await logAction({
    userRole: ACTOR,
    action: 'AUDIT_CREATED',
    entity: 'Audit',
    entityId: audit._id,
    newValue: { auditNumber: audit.auditNumber, auditType, hospital: hospital.facilityName, targetDate: audit.targetDate, externalRef },
    reason: SOURCE_LABEL,
    req,
  });

  // 6. Tell the admins a new audit is waiting for a team.
  try {
    const admins = await User.find({ role: 'ADMIN', isActive: { $ne: false } }).select('_id').lean();
    await Promise.all(admins.map((admin) => createNotification({
      recipientId: admin._id,
      type: 'AUDIT_RECEIVED',
      title: 'New audit received',
      message: `${audit.auditNumber} · ${auditType} at ${hospital.facilityName}, ${hospital.district}. Assign a team.`,
      relatedEntity: 'Audit',
      relatedEntityId: audit._id,
    })));
  } catch (err) {
    console.error('Intake notification failed:', err.message);
  }

  return res.status(201).json({
    success: true,
    message: 'Audit created; team assignment is pending.',
    hospitalCreated,
    audit: summary(audit, hospital),
  });
};

const summary = (audit, hospital) => ({
  id: audit._id,
  auditNumber: audit.auditNumber,
  auditType: audit.auditType,
  auditDate: audit.targetDate,
  status: audit.status,
  teamAssigned: audit.status !== 'PLANNED',
  externalRef: audit.externalRef || null,
  hospital: hospital ? { id: hospital._id, facilityId: hospital.facilityId, facilityName: hospital.facilityName, district: hospital.district } : null,
});

module.exports = { receiveAudit };
