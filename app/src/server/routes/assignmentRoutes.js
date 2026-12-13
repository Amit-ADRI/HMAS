// Express-compatible router (see src/server/http/router.js); Express itself is not used.
const router = require('../http/router')();
const {
  createAssignment,
  getAssignment,
  getAssignments,
  getMyAssignments,
  acknowledgeAssignment,
  manuallyReassign,
  startAudit,
} = require('../controllers/assignmentController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);

// Static routes first (before /:id)
router.get('/my-assignments', authorize('TEAM_LEAD'), getMyAssignments);

router.post('/', authorize('ADMIN'), createAssignment);
router.get('/', authorize('ADMIN'), getAssignments);

// Parameterized routes
router.get('/:id', getAssignment);
router.post('/:id/acknowledge', authorize('TEAM_LEAD'), acknowledgeAssignment);
router.post('/:id/reassign', authorize('ADMIN'), manuallyReassign);
router.post('/:id/start-audit', authorize('TEAM_LEAD'), startAudit);

module.exports = router;
