const Document = require("../models/Document");
const Contract = require("../models/Contract");
const ExpenseControlDecision = require("../models/ExpenseControlDecision");
const { HttpError } = require("../utils/httpError");

function assertTenantScope(companyId) {
  if (!companyId) throw new Error("Tenant companyId is required for expense control access.");
}

async function loadExpenseControlSources(companyId, { historyFrom, dateTo }) {
  assertTenantScope(companyId);
  const [documents, contracts] = await Promise.all([
    Document.find({ companyId, status: { $in: ["approved", "exported"] }, "data.issueDate": { $gte: historyFrom, $lte: dateTo } })
      .select("_id status data.documentType data.documentNumber data.issueDate data.supplierName data.supplierVatNumber data.totalAmount data.netAmount data.currency data.items")
      .sort({ "data.issueDate": 1, _id: 1 }).limit(10001).lean(),
    Contract.find({ companyId, status: "extracted", "data.endDate": { $gte: historyFrom } })
      .select("_id status data.title data.contractType data.partyA data.partyB data.startDate data.endDate data.renewsAutomatically data.currency")
      .sort({ "data.endDate": -1, _id: 1 }).limit(1001).lean()
  ]);
  if (documents.length > 10000 || contracts.length > 1000) {
    throw new HttpError(422, "Обемът надхвърля лимита за анализ (10 000 документа или 1 000 договора). Не е показан частичен резултат.");
  }
  return { documents, contracts };
}

async function listExpenseControlDecisions(companyId, month, fingerprints) {
  assertTenantScope(companyId);
  if (!fingerprints.length) return [];
  return ExpenseControlDecision.find({ companyId, month, fingerprint: { $in: fingerprints } }).select("fingerprint status note decidedAt").lean();
}

async function saveExpenseControlDecision(companyId, userId, { month, fingerprint, status, note }) {
  assertTenantScope(companyId);
  const query = { companyId, month, fingerprint };
  const update = { $set: { status, note, decidedBy: userId, decidedAt: new Date() } };
  const options = { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true };
  let decision;
  try {
    decision = await ExpenseControlDecision.findOneAndUpdate(query, update, options);
  } catch (error) {
    // Simultaneous first decisions use the unique tenant/month/fingerprint index.
    if (error.code !== 11000) throw error;
    decision = await ExpenseControlDecision.findOneAndUpdate(query, update, { new: true, runValidators: true });
  }
  return { fingerprint: decision.fingerprint, status: decision.status, note: decision.note, decidedAt: decision.decidedAt };
}

module.exports = { loadExpenseControlSources, listExpenseControlDecisions, saveExpenseControlDecision };
