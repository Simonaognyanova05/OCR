const express = require("express");
const { requireAuth, requireRole } = require("../middleware/authMiddleware");
const { exportRateLimit } = require("../middleware/rateLimitMiddleware");
const { overviewHandler, pricesHandler, decisionHandler, reportHandler } = require("../controllers/expenseControlController");

const router = express.Router();
router.use(requireAuth, requireRole(["owner", "accountant"]));
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});
router.get("/", overviewHandler);
router.get("/prices", pricesHandler);
router.put("/decisions/:fingerprint", decisionHandler);
router.get("/report/pdf", exportRateLimit, reportHandler);

module.exports = router;
