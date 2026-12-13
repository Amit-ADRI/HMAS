// Express-compatible router (see src/server/http/router.js); Express itself is not used.
const router = require('../http/router')();
const { getAuditLogs } = require('../controllers/auditLogController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);
router.use(authorize('ADMIN'));

router.get('/', getAuditLogs);

module.exports = router;
