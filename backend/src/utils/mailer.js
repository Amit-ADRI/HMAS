const nodemailer = require('nodemailer');

// Seed/demo accounts use this domain; it is not a mailbox anyone reads, so never send to it.
const PLACEHOLDER_DOMAIN = '@hams.gov.in';

let transporter;
const getTransporter = () => {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT) || 465;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '-');
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');

// Everyone on the team who has a real email: the team lead's login, the team's contact email, and members.
const teamRecipients = (team) => {
  const emails = [team?.teamLead?.email, team?.teamLeadEmail, ...(team?.members || []).map((member) => member.email)]
    .filter(Boolean)
    .map((email) => email.trim().toLowerCase())
    .filter((email) => !email.endsWith(PLACEHOLDER_DOMAIN));
  return [...new Set(emails)];
};

/**
 * Email the team that an audit has been assigned to it. Never throws: a mail failure
 * must not undo or block the assignment, so problems are only logged.
 */
const sendAssignmentEmail = async ({ team, audit, hospital, assignment }) => {
  try {
    const mail = getTransporter();
    if (!mail) {
      console.warn('[mail] SMTP_USER/SMTP_PASS not set; assignment email skipped.');
      return;
    }
    const to = teamRecipients(team);
    if (!to.length) {
      console.warn(`[mail] Team ${team?.teamName || ''} has no email address; assignment email skipped.`);
      return;
    }

    const link = `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '')}/team/assignments/${assignment._id}`;
    const leadName = team.teamLead?.name || 'Team Lead';
    const rows = [
      ['Audit number', audit.auditNumber],
      ['Audit type', audit.auditType],
      ['Team', team.teamName],
      ['Hospital', hospital?.facilityName],
      ['Facility ID', hospital?.facilityId],
      ['District', hospital?.district],
      ['Target assigned', fmtDate(audit.targetDate)],
      ['Expected audit date', fmtDate(assignment.expectedAuditDate)],
      ['Accept by', fmtDateTime(assignment.acknowledgementDeadline)],
      ['Assignment no.', assignment.assignmentId],
    ];
    // Same order as the order PDF and the on-screen form, so all three show the same text.
    const instructions = audit.instructions || assignment.instructions || audit.reason;

    const html = `
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#0f172a;max-width:560px">
        <p>Dear ${escapeHtml(leadName)},</p>
        <p>A new audit has been assigned to you in AO BSSS. Please log in and accept it before the deadline.</p>
        <table style="border-collapse:collapse;width:100%;margin:12px 0">
          ${rows.map(([label, value]) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#475569;width:40%">${label}</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:bold">${escapeHtml(value || '-')}</td></tr>`).join('')}
        </table>
        ${instructions ? `<p><strong>Instructions:</strong><br>${escapeHtml(instructions)}</p>` : ''}
        <p><a href="${link}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 16px;border-radius:4px;text-decoration:none">Open assignment in AO BSSS</a></p>
        <p style="color:#64748b;font-size:12px">This is an automated message from AO BSSS.</p>
      </div>`;
    const text = [
      `Dear ${leadName},`,
      'A new audit has been assigned to you in AO BSSS. Please log in and accept it before the deadline.',
      '',
      ...rows.map(([label, value]) => `${label}: ${value || '-'}`),
      ...(instructions ? ['', `Instructions: ${instructions}`] : []),
      '',
      `Open the assignment: ${link}`,
    ].join('\n');

    const info = await mail.sendMail({
      from: process.env.MAIL_FROM || `AO BSSS <${process.env.SMTP_USER}>`,
      to,
      subject: `New audit assigned: ${audit.auditNumber} - ${hospital?.facilityName || 'Hospital'}`,
      text,
      html,
    });
    console.log(`[mail] Assignment email for ${audit.auditNumber} sent to ${to.join(', ')} (${info.messageId})`);
  } catch (error) {
    console.error(`[mail] Assignment email for ${audit?.auditNumber || 'audit'} failed: ${error.message}`);
  }
};

// Admin mailboxes: ADMIN_NOTIFY_EMAIL (comma-separated) when set, and only those.
// The admin login id (e.g. ao@bsss.gov.in) is not necessarily a mailbox, so it is used only as a fallback.
const adminRecipients = async () => {
  const configured = String(process.env.ADMIN_NOTIFY_EMAIL || '').split(',').map((email) => email.trim()).filter(Boolean);
  let emails = configured;
  if (!configured.length) {
    const User = require('../models/User');
    const admins = await User.find({ role: 'ADMIN', isActive: true }).select('email').lean();
    emails = admins.map((admin) => admin.email);
  }
  emails = emails
    .map((email) => String(email || '').trim().toLowerCase())
    .filter((email) => email && !email.endsWith(PLACEHOLDER_DOMAIN));
  return [...new Set(emails)];
};

/**
 * Email the admin that a team has submitted its final report. The mail goes out through the
 * system mailbox (SMTP_USER) but carries the team's name and email as the sender name, and
 * replies go straight to the team lead. Never throws.
 */
const sendReportSubmittedEmail = async ({ team, audit, hospital, submittedBy, submittedAt, remarks }) => {
  try {
    const mail = getTransporter();
    if (!mail) { console.warn('[mail] SMTP_USER/SMTP_PASS not set; submission email skipped.'); return; }
    const to = await adminRecipients();
    if (!to.length) { console.warn(`[mail] No admin email configured (set ADMIN_NOTIFY_EMAIL); submission email for ${audit.auditNumber} skipped.`); return; }

    const teamEmail = [submittedBy?.email, team?.teamLead?.email, team?.teamLeadEmail]
      .map((email) => String(email || '').trim().toLowerCase())
      .find((email) => email && !email.endsWith(PLACEHOLDER_DOMAIN));
    const teamName = team?.teamName || submittedBy?.name || 'Audit team';
    const senderName = String(teamEmail ? `${teamName} (${teamEmail})` : teamName).replace(/["<>]/g, '');
    const result = audit.isSuspicious ? 'Suspicious' : 'Not suspicious (Genuine)';
    const link = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/admin/audits/${audit._id}`;
    const rows = [
      ['Audit number', audit.auditNumber],
      ['Audit type', audit.auditType],
      ['Hospital', hospital?.facilityName],
      ['Facility ID', hospital?.facilityId],
      ['District', hospital?.district],
      ['Team', teamName],
      ['Submitted by', [submittedBy?.name, teamEmail].filter(Boolean).join(' - ')],
      ['Submitted on', fmtDateTime(submittedAt)],
      ['Target assigned', fmtDate(audit.targetDate)],
      ['Result', result],
      ...(audit.isSuspicious && audit.suspicionRemarks ? [['Suspicion remarks', audit.suspicionRemarks]] : []),
      ...(remarks ? [['Remarks', remarks]] : []),
    ];
    const html = `
      <div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
        <p>${escapeHtml(teamName)} has submitted the final report for the audit below. The report is now locked.</p>
        <table style="border-collapse:collapse">${rows.map(([label, value]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b">${escapeHtml(label)}</td><td style="padding:4px 0;font-weight:bold">${escapeHtml(value || '-')}</td></tr>`).join('')}</table>
        <p><a href="${link}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 16px;border-radius:4px;text-decoration:none">Open audit in AO BSSS</a></p>
        <p style="color:#64748b;font-size:12px">Reply to this email to contact the team directly.</p>
      </div>`;
    const text = [
      `${teamName} has submitted the final report for the audit below. The report is now locked.`, '',
      ...rows.map(([label, value]) => `${label}: ${value || '-'}`), '',
      `Open the audit: ${link}`,
    ].join('\n');

    const info = await mail.sendMail({
      from: { name: senderName, address: process.env.SMTP_USER },
      ...(teamEmail ? { replyTo: teamEmail } : {}),
      to,
      subject: `Report submitted: ${audit.auditNumber} - ${hospital?.facilityName || 'Hospital'} (${teamName})`,
      text,
      html,
    });
    console.log(`[mail] Submission email for ${audit.auditNumber} sent to ${to.join(', ')} (${info.messageId})`);
  } catch (error) {
    console.error(`[mail] Submission email for ${audit?.auditNumber || 'audit'} failed: ${error.message}`);
  }
};

module.exports = { sendAssignmentEmail, sendReportSubmittedEmail };
