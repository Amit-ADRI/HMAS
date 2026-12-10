const Hospital = require('../models/Hospital');
const Setting = require('../models/Setting');
const Audit = require('../models/Audit');
const User = require('../models/User');

const { AUDIT_TYPES } = Audit;

/**
 * One-way, idempotent data migration:
 *  - Hospital type "Government" is renamed to "Public" (hospitals and the hospitalTypes setting).
 *  - AMS covers Bihar only, so every hospital's state is set to Bihar.
 *  - Audits without a valid audit type become "Hospital Audit"; the auditTypes setting lists the two supported types.
 *  - Audits take the priority of their current assignment, so every page shows the same priority.
 *
 * Uses raw collection updates so the model setters don't need to load each document.
 */
const migrateDataConsistency = async () => {
  const renamed = await Hospital.collection.updateMany({ hospitalType: 'Government' }, { $set: { hospitalType: 'Public' } });
  const restated = await Hospital.collection.updateMany({ state: { $ne: 'Bihar' } }, { $set: { state: 'Bihar' } });

  const setting = await Setting.collection.findOne({ key: 'hospitalTypes' });
  if (Array.isArray(setting?.value) && setting.value.includes('Government')) {
    const value = [...new Set(setting.value.map((type) => (type === 'Government' ? 'Public' : type)))];
    await Setting.collection.updateOne({ _id: setting._id }, { $set: { value } });
  }

  // Audits created before audit types existed were all hospital audits.
  const typed = await Audit.collection.updateMany({ auditType: { $nin: AUDIT_TYPES } }, { $set: { auditType: 'Hospital Audit' } });

  // Priority lives on the assignment; copy it to audits that do not have it yet.
  const Assignment = require('../models/Assignment');
  const missingPriority = await Audit.collection.find({ priority: { $exists: false } }, { projection: { _id: 1 } }).toArray();
  let prioritised = 0;
  for (const { _id } of missingPriority) {
    const current = await Assignment.collection.findOne({ audit: _id, status: { $nin: ['REASSIGNED', 'CANCELLED'] } }, { sort: { createdAt: -1 } });
    if (current?.priority) { await Audit.collection.updateOne({ _id }, { $set: { priority: current.priority } }); prioritised += 1; }
  }

  // The audit-type list shown in settings follows the two supported audit types.
  await Setting.collection.updateOne(
    { key: 'auditTypes', value: { $ne: AUDIT_TYPES } },
    { $set: { value: AUDIT_TYPES } }
  );

  // The organisation is AO BSSS (only replaces the old default; a name the admin typed is kept).
  await Setting.collection.updateOne(
    { key: 'generalSettings', 'value.organizationName': 'Audit Management System' },
    { $set: { 'value.organizationName': 'AO BSSS' } }
  );

  // The administrator is shown as "AO BSSS" everywhere (orders, emails, activity).
  const adminRenamed = await User.collection.updateMany({ role: 'ADMIN', name: 'AMS Administrator' }, { $set: { name: 'AO BSSS' } });

  // There is no scheduling step any more: accepted audits go straight to Start.
  // Audits left in SCHEDULED become ACCEPTED, and their open schedules are closed.
  const unscheduled = await Audit.collection.updateMany(
    { status: 'SCHEDULED' },
    { $set: { status: 'ACCEPTED' }, $push: { statusHistory: { status: 'ACCEPTED', changedAt: new Date(), reason: 'Scheduling step removed' } } }
  );
  if (unscheduled.modifiedCount) {
    await require('../models/AuditSchedule').collection.updateMany({ status: 'SCHEDULED' }, { $set: { status: 'CANCELLED' } });
  }
  if (adminRenamed.modifiedCount || unscheduled.modifiedCount) {
    console.log(`[migration] ${adminRenamed.modifiedCount} admin renamed to AO BSSS, ${unscheduled.modifiedCount} scheduled audits moved to ACCEPTED`);
  }

  if (renamed.modifiedCount || restated.modifiedCount || typed.modifiedCount || prioritised) {
    console.log(`[migration] data-consistency: ${renamed.modifiedCount} hospitals renamed Government -> Public, ${restated.modifiedCount} hospitals set to Bihar, ${typed.modifiedCount} audits set to Hospital Audit, ${prioritised} audit priorities copied from assignments`);
  }
};

module.exports = { migrateDataConsistency };
