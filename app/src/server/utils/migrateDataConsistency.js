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
 *  - Priority is no longer used: it is removed from audits, assignments, hospitals and settings.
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

  // Priority was removed from the product: clear the stored values.
  const Assignment = require('../models/Assignment');
  const unprioritised = (await Audit.collection.updateMany({ priority: { $exists: true } }, { $unset: { priority: '' } })).modifiedCount
    + (await Assignment.collection.updateMany({ priority: { $exists: true } }, { $unset: { priority: '' } })).modifiedCount
    + (await Hospital.collection.updateMany({ auditPriority: { $exists: true } }, { $unset: { auditPriority: '' } })).modifiedCount
    + (await Setting.collection.deleteOne({ key: 'priorities' })).deletedCount;

  // The audit-type list shown in settings follows the two supported audit types.
  await Setting.collection.updateOne(
    { key: 'auditTypes', value: { $ne: AUDIT_TYPES } },
    { $set: { value: AUDIT_TYPES } }
  );

  // The app is shown as AMS (only replaces earlier defaults; a name the admin typed is kept).
  await Setting.collection.updateOne(
    { key: 'generalSettings', 'value.organizationName': { $in: ['Audit Management System', 'AO BSSS'] } },
    { $set: { 'value.organizationName': 'AMS' } }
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

  if (renamed.modifiedCount || restated.modifiedCount || typed.modifiedCount || unprioritised) {
    console.log(`[migration] data-consistency: ${renamed.modifiedCount} hospitals renamed Government -> Public, ${restated.modifiedCount} hospitals set to Bihar, ${typed.modifiedCount} audits set to Hospital Audit, ${unprioritised} priority values removed`);
  }
};

module.exports = { migrateDataConsistency };
