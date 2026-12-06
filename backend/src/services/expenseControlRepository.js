const Document = require("../models/Document");
const Contract = require("../models/Contract");
const ExpenseControlDecision = require("../models/ExpenseControlDecision");
const { HttpError } = require("../utils/httpError");
const { Types } = require("mongoose");

function assertTenantScope(companyId) {
  if (!companyId) throw new Error("Tenant companyId is required for expense control access.");
}

async function loadExpenseControlSources(companyId, { historyFrom, dateTo }) {
  assertTenantScope(companyId);
  const [documents, contracts] = await Promise.all([
    Document.find({ companyId, status: { $in: ["approved", "exported"] }, documentType: { $in: ["invoice", "receipt"] }, "data.issueDate": { $gte: historyFrom, $lte: dateTo } })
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

async function getExpenseControlAvailability(companyId) {
  assertTenantScope(companyId);
  // Aggregation does not apply Mongoose's normal ObjectId query casting.
  const tenantId = new Types.ObjectId(companyId.toString());
  return Document.aggregate([
    { $match: { companyId: tenantId, documentType: { $nin: ["service_protocol", "handover_protocol", "warranty_card", "construction_estimate", "construction_act", "construction_offer", "construction_protocol"] } } },
    { $project: {
      status: 1,
      dateText: { $cond: [{ $eq: [{ $type: "$data.issueDate" }, "string"] }, "$data.issueDate", null] }
    } },
    { $set: { parsedDate: { $dateFromString: { dateString: "$dateText", format: "%Y-%m-%d", onError: null, onNull: null } } } },
    { $project: {
      status: 1,
      month: { $cond: [{ $and: [
        { $ne: ["$parsedDate", null] },
        { $regexMatch: { input: { $ifNull: ["$dateText", ""] }, regex: /^(19|20|21)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/ } },
        { $eq: [{ $dateToString: { date: "$parsedDate", format: "%Y-%m-%d", onNull: null } }, "$dateText"] }
      ] }, { $substrBytes: ["$dateText", 0, 7] }, null] }
    } },
    { $group: { _id: { month: "$month", status: "$status" }, count: { $sum: 1 } } }
  ]);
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

module.exports = { loadExpenseControlSources, listExpenseControlDecisions, saveExpenseControlDecision, getExpenseControlAvailability };
