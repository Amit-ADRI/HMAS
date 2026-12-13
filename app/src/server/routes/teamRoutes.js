// Express-compatible router (see src/server/http/router.js); Express itself is not used.
const router = require('../http/router')();
const {
  getTeams,
  getTeam,
  getTeamAssignments,
  getMyTeam,
  updateMyTeamMembers,
  createTeam,
  updateTeam,
  deleteTeam,
  updateAvailability,
  getTeamWorkload,
} = require('../controllers/teamController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);

router.get('/', authorize('ADMIN'), getTeams);
router.post('/', authorize('ADMIN'), createTeam);
router.get('/:id/assignments', authorize('ADMIN'), getTeamAssignments);
router.get('/my-team', authorize('TEAM_LEAD'), getMyTeam);
router.put('/my-team/members', authorize('TEAM_LEAD'), updateMyTeamMembers);
router.get('/:id', authorize('ADMIN'), getTeam);
router.put('/:id', authorize('ADMIN'), updateTeam);
router.delete('/:id', authorize('ADMIN'), deleteTeam);
router.patch('/:id/availability', updateAvailability);
router.get('/:id/workload', authorize('ADMIN'), getTeamWorkload);

module.exports = router;
