const { todayIst } = require('./dates');

// Shared definitions so every count and list means the same thing on every page.

// Open audits are not yet submitted or cancelled.
const CLOSED_AUDIT_STATUSES = ['SUBMITTED', 'CANCELLED'];

// Overdue: the target assigned day has passed (India time) and the report is not yet submitted.
// COMPLETED still needs the final submit, so it can be overdue; on-hold audits are paused by the admin.
const overdueFilter = () => ({
  targetDate: { $lt: new Date(`${todayIst()}T00:00:00+05:30`) },
  status: { $nin: [...CLOSED_AUDIT_STATUSES, 'ON_HOLD'] },
});

// A hospital can be audited at most this many times in one calendar year (India time).
// The year is the year the audit was created, the same year printed in the audit number.
// Cancelled audits do not count.
const MAX_AUDITS_PER_HOSPITAL_PER_YEAR = 2;

const currentYearIst = () => Number(todayIst().slice(0, 4));

const yearCreatedFilter = (year = currentYearIst()) => ({
  createdAt: {
    $gte: new Date(`${year}-01-01T00:00:00+05:30`),
    $lt: new Date(`${year + 1}-01-01T00:00:00+05:30`),
  },
  status: { $ne: 'CANCELLED' },
});

// Hospital ids that already have the maximum number of audits this year.
const hospitalsAtYearlyLimit = async (year = currentYearIst()) => {
  const Audit = require('../models/Audit');
  const rows = await Audit.aggregate([
    { $match: yearCreatedFilter(year) },
    { $group: { _id: '$hospital', count: { $sum: 1 } } },
    { $match: { count: { $gte: MAX_AUDITS_PER_HOSPITAL_PER_YEAR } } },
  ]);
  return rows.map((row) => row._id);
};

module.exports = {
  CLOSED_AUDIT_STATUSES, overdueFilter,
  MAX_AUDITS_PER_HOSPITAL_PER_YEAR, currentYearIst, yearCreatedFilter, hospitalsAtYearlyLimit,
};
