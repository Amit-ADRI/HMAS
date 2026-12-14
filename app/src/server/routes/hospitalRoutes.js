// Express-compatible router (see src/server/http/router.js); Express itself is not used.
const router = require('../http/router')();
const {
  getHospitals,
  getHospital,
  createHospital,
  updateHospital,
  deleteHospital,
  getHospitalAuditHistory,
  getHospitalHistory,
  bulkOperation,
} = require('../controllers/hospitalController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);

router.get('/', getHospitals);
router.post('/', authorize('ADMIN'), createHospital);
router.post('/bulk', authorize('ADMIN'), bulkOperation);
router.get('/:id', getHospital);
router.put('/:id', authorize('ADMIN'), updateHospital);
router.delete('/:id', authorize('ADMIN'), deleteHospital);
router.get('/:id/audits', authorize('ADMIN'), getHospitalAuditHistory);
router.get('/:id/history', authorize('ADMIN'), getHospitalHistory);

module.exports = router;
