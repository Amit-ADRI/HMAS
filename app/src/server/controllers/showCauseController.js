// Forward a submitted Hospital Audit to the Show Cause application, which opens a show-cause case
// for the hospital. The call is made from the server so the API key never reaches a browser.
const mongoose = require('mongoose');
const Audit = require('../models/Audit');
const { logAction } = require('../utils/auditLogger');
const { isValidDate, istDay, todayIst } = require('../utils/dates');

const COMPLAINT_SOURCE = 'others';
const COMPLAINT_SOURCE_OTHER = 'AMS audit';
const SENDING_LOCK_MS = 60 * 1000;
const TIMEOUT_MS = 20 * 1000;

// Rules for whether an audit can be sent; the audit page uses the same rules.
const showCauseBlocker = (audit) => {
  if (audit.auditType !== 'Hospital Audit') return 'Only Hospital Audits can be sent to Show Cause.';
  if (audit.status !== 'SUBMITTED') return 'The audit report must be submitted first.';
  if (audit.showCause?.recordId) return `Already sent to Show Cause (letter ${audit.showCause.letterNumber}).`;
  return null;
};

const submittedDay = (audit) => {
  const entry = [...(audit.statusHistory || [])].reverse().find((item) => item.status === 'SUBMITTED');
  return istDay(entry?.changedAt || audit.updatedAt);
};

const defaultRemarks = (audit) => {
  const verdict = audit.isSuspicious === true ? 'Suspicious' : audit.isSuspicious === false ? 'Genuine' : 'Assessment not recorded';
  return [`AMS audit ${audit.auditNumber}: ${verdict}.`, audit.suspicionRemarks].filter(Boolean).join(' ');
};

// Turn the Show Cause API's error body into one readable line.
const describeError = (body, status) => {
  const fields = body?.details?.fieldErrors;
  const list = fields ? Object.entries(fields).map(([field, msgs]) => `${field}: ${[].concat(msgs).join(', ')}`) : [];
  return [body?.error || body?.message || `Show Cause application returned HTTP ${status}`, ...list].filter((v, i, a) => a.indexOf(v) === i).join(' · ');
};

// POST /api/v1/audits/:id/show-cause  { letterNumber, letterDate?, replyDueDays?, complaintDate?, remarks? }
const sendToShowCause = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Invalid audit id.' });

  const url = (process.env.SHOW_CAUSE_API_URL || '').trim();
  const key = (process.env.SHOW_CAUSE_API_KEY || '').trim();
  if (!url || !key) return res.status(503).json({ success: false, message: 'Show Cause integration is not configured on this server (SHOW_CAUSE_API_URL / SHOW_CAUSE_API_KEY).' });

  const audit = await Audit.findById(id).populate('hospital', 'facilityId facilityName district');
  if (!audit) return res.status(404).json({ success: false, message: 'Audit not found.' });
  const blocked = showCauseBlocker(audit);
  if (blocked) return res.status(409).json({ success: false, message: blocked });
  if (!audit.hospital) return res.status(400).json({ success: false, message: 'The audit has no hospital.' });

  // Validate what the admin typed.
  const body = req.body || {};
  const letterNumber = String(body.letterNumber || '').trim();
  const letterDate = body.letterDate ? istDay(body.letterDate) : todayIst();
  const replyDueDays = body.replyDueDays === undefined || body.replyDueDays === '' ? 7 : Number(body.replyDueDays);
  const complaintDate = body.complaintDate ? istDay(body.complaintDate) : submittedDay(audit);
  const remarks = String(body.remarks ?? defaultRemarks(audit)).trim();
  const errors = [];
  if (!letterNumber) errors.push('Letter number is required.');
  else if (letterNumber.length > 100) errors.push('Letter number: at most 100 characters.');
  if (!isValidDate(letterDate)) errors.push('Letter date is not a valid date.');
  if (!Number.isInteger(replyDueDays) || replyDueDays < 1 || replyDueDays > 90) errors.push('Reply due days must be a whole number from 1 to 90.');
  if (!isValidDate(complaintDate)) errors.push('Complaint date is not a valid date.');
  if (remarks.length > 2000) errors.push('Remarks: at most 2000 characters.');
  if (errors.length) return res.status(400).json({ success: false, message: errors.join(' '), errors });

  // Claim the audit so two clicks (or two admins) cannot open two cases at once.
  const claimed = await Audit.findOneAndUpdate(
    {
      _id: audit._id,
      'showCause.recordId': { $exists: false },
      $or: [{ 'showCause.sendingAt': { $exists: false } }, { 'showCause.sendingAt': { $lt: new Date(Date.now() - SENDING_LOCK_MS) } }],
    },
    { $set: { 'showCause.sendingAt': new Date() } },
  );
  if (!claimed) return res.status(409).json({ success: false, message: 'This audit is already being sent to Show Cause. Refresh the page in a moment.' });
  const release = () => Audit.updateOne({ _id: audit._id }, { $unset: { 'showCause.sendingAt': 1 } }).catch(() => {});

  const payload = {
    sourceSystem: 'AMS',
    sourceId: audit.auditNumber,
    hospitalName: audit.hospital.facilityName,
    hospitalId: audit.hospital.facilityId,
    district: audit.hospital.district,
    letterNumber,
    letterDate,
    replyDueDays,
    complaintSource: COMPLAINT_SOURCE,
    complaintSourceOther: COMPLAINT_SOURCE_OTHER,
    complaintDate,
    remarks,
  };

  let response;
  let result = {};
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    result = await response.json().catch(() => ({}));
  } catch (err) {
    await release();
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    return res.status(502).json({ success: false, message: timedOut ? 'The Show Cause application did not respond in time. Try again.' : `Could not reach the Show Cause application: ${err.message}` });
  }

  if (!response.ok || !result.id) {
    await release();
    return res.status(502).json({ success: false, message: `Show Cause application refused the record: ${describeError(result, response.status)}` });
  }

  const showCause = {
    recordId: String(result.id),
    letterNumber: result.letterNumber || letterNumber,
    letterDate,
    replyDueDays,
    replyDueBy: result.replyDueBy || null,
    stage: result.stage || result.status || null,
    complaintDate,
    remarks,
    sentAt: new Date(),
    sentBy: req.user._id,
  };
  await Audit.updateOne(
    { _id: audit._id },
    {
      $set: { showCause },
      $push: { activityTimeline: { action: 'SENT_TO_SHOW_CAUSE', performedBy: req.user._id, performedByRole: req.user.role, timestamp: new Date(), details: { letterNumber: showCause.letterNumber, recordId: showCause.recordId, replyDueBy: showCause.replyDueBy } } },
    },
  );
  await logAction({
    userId: req.user._id,
    userRole: req.user.role,
    action: 'SENT_TO_SHOW_CAUSE',
    entity: 'Audit',
    entityId: audit._id,
    newValue: { auditNumber: audit.auditNumber, hospital: audit.hospital.facilityName, ...showCause, sentBy: undefined },
    req,
  });

  return res.status(200).json({ success: true, message: `Sent to Show Cause — letter ${showCause.letterNumber}${showCause.replyDueBy ? `, reply due ${showCause.replyDueBy}` : ''}.`, showCause });
};

module.exports = { sendToShowCause, showCauseBlocker };
