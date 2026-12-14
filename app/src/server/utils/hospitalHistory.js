// Hospital history: what changed in a hospital's details, by whom and how (edit, import, bulk action),
// plus helpers to build the per-hospital timeline.
const AuditLog = require('../models/AuditLog');

// Fields shown in the history, with the label the hospital page uses.
const HISTORY_FIELDS = {
  facilityName: 'Hospital name',
  facilityType: 'Facility type',
  hospitalType: 'Hospital type',
  district: 'District',
  address: 'Address',
  pinCode: 'Pin code',
  totalBedStrength: 'Beds',
  specialities: 'Specialities',
  schemeCode: 'Scheme code',
  nodalOfficerName: 'Nodal officer',
  nodalOfficerNumber: 'Nodal officer phone',
  nodalOfficerEmail: 'Nodal officer email',
  riskCategory: 'Risk category',
  latitude: 'Latitude',
  longitude: 'Longitude',
  isActive: 'Active',
};

const show = (value) => {
  if (value === undefined || value === null || value === '') return '';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value).trim();
};

// before/after are full plain objects. Changed fields only: { from: { field: old }, to: { field: new } }, or null when nothing changed.
const diffHospital = (before, after) => {
  const from = {};
  const to = {};
  Object.keys(HISTORY_FIELDS).forEach((field) => {
    const a = show(before?.[field]);
    const b = show(after?.[field]);
    if (a !== b) { from[field] = a; to[field] = b; }
  });
  return Object.keys(to).length ? { from, to } : null;
};

// One log entry per hospital. `how` says where the change came from (shown in the timeline).
const historyEntry = ({ req, hospitalId, action, diff, how, extra }) => ({
  userId: req.user?._id,
  userRole: req.user?.role,
  action,
  entity: 'Hospital',
  entityId: hospitalId,
  oldValue: diff ? JSON.stringify(diff.from) : undefined,
  newValue: JSON.stringify({ ...(diff ? diff.to : {}), ...(extra || {}) }),
  reason: how,
  ipAddress: req.ip,
  device: req.headers?.['user-agent'],
  timestamp: new Date(),
});

// Bulk write (imports / bulk actions); history must never break the main operation.
const writeHistory = async (entries) => {
  if (!entries.length) return;
  try {
    await AuditLog.insertMany(entries, { ordered: false });
  } catch (err) {
    console.error('Hospital history write failed:', err.message);
  }
};

module.exports = { HISTORY_FIELDS, diffHospital, historyEntry, writeHistory, show };
