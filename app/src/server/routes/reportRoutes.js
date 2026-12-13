// Express-compatible router (see src/server/http/router.js); Express itself is not used.
const router = require('../http/router')();
const {
  getReport,
  downloadReportPdf,
  downloadEvidencePackage,
  completeAudit,
  submitReport,
  reportUpload,
  uploadReport,
  downloadReportFile,
} = require('../controllers/reportController');
const { listReports, getReportFilters, exportReports } = require('../controllers/reportExplorerController');
const { protect, authorize } = require('../middleware/auth');
const { authorizeAuditAccess } = require('../middleware/auditAccess');

router.use(protect);

// Reports explorer (admin). Static paths must stay above '/:auditId'.
router.get('/', authorize('ADMIN'), listReports);
router.get('/filters', authorize('ADMIN'), getReportFilters);
router.get('/export', authorize('ADMIN'), exportReports);

router.get('/:auditId', authorizeAuditAccess, getReport);
router.get('/:auditId/pdf', authorizeAuditAccess, downloadReportPdf);
router.get('/:auditId/evidence-package', authorizeAuditAccess, downloadEvidencePackage);
router.get('/:auditId/download-file', authorizeAuditAccess, downloadReportFile);
router.post('/:auditId/upload', authorize('TEAM_LEAD'), authorizeAuditAccess, reportUpload.single('file'), uploadReport);
router.post('/:auditId/complete', authorize('TEAM_LEAD'), authorizeAuditAccess, completeAudit);
// Submission is final: there are no return / approve / reopen endpoints.
router.post('/:auditId/submit', authorize('TEAM_LEAD'), authorizeAuditAccess, submitReport);

module.exports = router;
