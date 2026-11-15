const service = require("../services/expenseControlService");
const { generateExpenseControlReport } = require("../services/expenseControlReportService");

async function overviewHandler(req, res, next) {
  try {
    res.json(await service.getExpenseControlOverview(req.query, req.auth));
  } catch (error) { next(error); }
}

async function pricesHandler(req, res, next) {
  try {
    res.json(await service.getExpenseControlPrices(req.query, req.auth));
  } catch (error) { next(error); }
}

async function decisionHandler(req, res, next) {
  try {
    res.json(await service.updateExpenseControlDecision(req.params.fingerprint, req.body, req.auth));
  } catch (error) { next(error); }
}

async function reportHandler(req, res, next) {
  try {
    const report = await generateExpenseControlReport(req.query.month, req.auth);
    res.setHeader("Content-Type", report.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${report.filename}"`);
    res.send(report.buffer);
  } catch (error) { next(error); }
}

module.exports = { overviewHandler, pricesHandler, decisionHandler, reportHandler };
