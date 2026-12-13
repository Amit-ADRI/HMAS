// Express-compatible router (see src/server/http/router.js); Express itself is not used.
const router = require('../http/router')();
const { getAdminDashboard, getTeamLeadDashboard } = require('../controllers/dashboardController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);

router.get('/admin', authorize('ADMIN'), getAdminDashboard);
router.get('/team-lead', authorize('TEAM_LEAD'), getTeamLeadDashboard);

module.exports = router;
