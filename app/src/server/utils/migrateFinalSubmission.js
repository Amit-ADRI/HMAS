const Audit = require('../models/Audit');
const AuditReport = require('../models/AuditReport');

/**
 * One-way, idempotent migration from the old review workflow
 * (SUBMITTED -> UNDER_REVIEW -> APPROVED/RETURNED -> CLOSED) to the
 * "submit is final" workflow.
 *
 *  - UNDER_REVIEW / APPROVED / CLOSED audits  -> SUBMITTED (final)
 *  - RETURNED audits                          -> COMPLETED (team lead can submit once more)
 *  - AuditReport APPROVED                     -> SUBMITTED
 *  - AuditReport RETURNED                     -> DRAFT
 *  - Backfills AuditReport.submittedAt/submittedBy from the latest version.
 *
 * Uses raw collection updates so it works even though the legacy enum values
 * have been removed from the Mongoose schemas.
 */
const migrateFinalSubmission = async () => {
  const audits = Audit.collection;
  const reports = AuditReport.collection;
  const now = new Date();

  const finalised = await audits.updateMany(
    { status: { $in: ['UNDER_REVIEW', 'APPROVED', 'CLOSED'] } },
    {
      $set: { status: 'SUBMITTED' },
      $push: { statusHistory: { status: 'SUBMITTED', changedAt: now, reason: 'Migrated: report submission is now final' } },
    }
  );
  const reopened = await audits.updateMany(
    { status: 'RETURNED' },
    {
      $set: { status: 'COMPLETED' },
      $push: { statusHistory: { status: 'COMPLETED', changedAt: now, reason: 'Migrated: returned report awaiting final submission' } },
    }
  );

  await reports.updateMany({ currentStatus: 'APPROVED' }, { $set: { currentStatus: 'SUBMITTED' } });
  await reports.updateMany({ currentStatus: 'RETURNED' }, { $set: { currentStatus: 'DRAFT' } });

  // Backfill top-level submission fields used by the reports explorer.
  const missing = await reports
    .find({ currentStatus: 'SUBMITTED', submittedAt: { $exists: false } })
    .project({ versions: 1, approvedAt: 1, updatedAt: 1 })
    .toArray();
  if (missing.length) {
    await reports.bulkWrite(
      missing.map((report) => {
        const latest = [...(report.versions || [])].reverse().find((version) => version.submittedAt) || {};
        return {
          updateOne: {
            filter: { _id: report._id },
            update: { $set: { submittedAt: latest.submittedAt || report.approvedAt || report.updatedAt || now, ...(latest.submittedBy ? { submittedBy: latest.submittedBy } : {}) } },
          },
        };
      })
    );
  }

  const changed = finalised.modifiedCount + reopened.modifiedCount + missing.length;
  if (changed) {
    console.log(`[migration] final-submission: ${finalised.modifiedCount} audits finalised, ${reopened.modifiedCount} returned audits moved to COMPLETED, ${missing.length} reports backfilled`);
  }
};

module.exports = { migrateFinalSubmission };
