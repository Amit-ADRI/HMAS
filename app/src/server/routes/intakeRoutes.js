// Express-compatible router (see src/server/http/router.js); Express itself is not used.
// External systems push hospitals + audits here, authenticated by x-api-key (no user login).
const router = require('../http/router')();
const { receiveAudit } = require('../controllers/intakeController');
const { requireApiKey } = require('../middleware/apiKey');

router.use(requireApiKey);

router.post('/audits', receiveAudit);

module.exports = router;
