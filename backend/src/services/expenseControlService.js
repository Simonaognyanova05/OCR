const repository = require("./expenseControlRepository");
const { analyzeExpenses, summarizeAlerts, normalizeText } = require("./expenseControlRules");
const { HttpError } = require("../utils/httpError");
const { summarizeDocumentAvailability } = require("../utils/expenseControlAvailability");

const alertTypes = new Set(["duplicate", "price_increase", "billing_frequency", "expired_contract"]);
const decisionStatuses = new Set(["open", "confirmed", "dismissed"]);

function getExpenseControlPeriod(month) {
  if (typeof month !== "string" || !/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new HttpError(400, "Изберете месец във формат YYYY-MM (1900–2199).");
  }
  const [year, number] = month.split("-").map(Number);
  return {
    month,
    dateFrom: `${month}-01`,
    dateTo: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10),
    historyFrom: new Date(Date.UTC(year - 1, number - 1, 1)).toISOString().slice(0, 10)
  };
}

function parsePage(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === "") return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
    throw new HttpError(400, "Невалидна страница или размер на страница.");
  }
  return Math.min(Number(value), max);
}

function paginate(values, query) {
  const requestedPage = parsePage(query.page, 1, 1000000);
  const limit = parsePage(query.limit, 20, 100);
  const pages = Math.ceil(values.length / limit);
  const page = Math.min(requestedPage, Math.max(1, pages));
  return { values: values.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: values.length, pages } };
}

function textFilter(value) {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || value.length > 80) throw new HttpError(400, "Филтърът трябва да съдържа до 80 символа.");
  return normalizeText(value);
}

function validateAlertFilters(query) {
  if (query.status !== undefined && query.status !== "" && !decisionStatuses.has(query.status)) throw new HttpError(400, "Невалиден статус на сигнал.");
  if (query.type !== undefined && query.type !== "" && !alertTypes.has(query.type)) throw new HttpError(400, "Невалиден вид на сигнал.");
  parsePage(query.page, 1);
  parsePage(query.limit, 20, 100);
}

async function getExpenseControlAnalysis(month, authContext) {
  const period = getExpenseControlPeriod(month);
  const companyId = authContext.company._id;
  const sources = await repository.loadExpenseControlSources(companyId, period);
  const result = analyzeExpenses(sources.documents, sources.contracts, { ...period, companyName: authContext.company.name });
  const decisions = await repository.listExpenseControlDecisions(companyId, month, result.alerts.map((alert) => alert.fingerprint));
  const decisionsByFingerprint = new Map(decisions.map((decision) => [decision.fingerprint, decision]));
  const alerts = result.alerts.map((alert) => {
    const decision = decisionsByFingerprint.get(alert.fingerprint);
    return decision ? { ...alert, status: decision.status, note: decision.note || "", decidedAt: decision.decidedAt } : alert;
  });
  return { ...period, generatedAt: new Date().toISOString(), coverage: result.coverage, summary: summarizeAlerts(alerts), alerts, prices: result.prices };
}

async function getExpenseControlOverview(query, authContext) {
  validateAlertFilters(query);
  getExpenseControlPeriod(query.month);
  const [result, availabilityGroups] = await Promise.all([
    getExpenseControlAnalysis(query.month, authContext),
    repository.getExpenseControlAvailability(authContext.company._id)
  ]);
  const { prices, alerts, ...analysis } = result;
  const filtered = alerts.filter((alert) => (!query.status || alert.status === query.status) && (!query.type || alert.type === query.type));
  const page = paginate(filtered, query);
  return { ...analysis, alerts: page.values, pagination: page.pagination,
    availability: summarizeDocumentAvailability(availabilityGroups, query.month) };
}

async function getExpenseControlPrices(query, authContext) {
  const supplier = textFilter(query.supplier);
  const item = textFilter(query.item);
  parsePage(query.page, 1);
  parsePage(query.limit, 20, 100);
  const analysis = await getExpenseControlAnalysis(query.month, authContext);
  const filtered = analysis.prices.filter((point) => normalizeText(point.supplierName).includes(supplier) && normalizeText(point.itemName).includes(item));
  const page = paginate(filtered, query);
  return { month: analysis.month, historyFrom: analysis.historyFrom, dateTo: analysis.dateTo, prices: page.values, pagination: page.pagination };
}

async function updateExpenseControlDecision(fingerprint, body, authContext) {
  if (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) throw new HttpError(400, "Невалиден идентификатор на сигнал.");
  if (!body || !decisionStatuses.has(body.status) || (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 1000))) {
    throw new HttpError(400, "Подайте статус open, confirmed или dismissed и бележка до 1 000 символа.");
  }
  const analysis = await getExpenseControlAnalysis(body.month, authContext);
  if (!analysis.alerts.some((alert) => alert.fingerprint === fingerprint)) {
    throw new HttpError(404, "Сигналът не е намерен в текущия фирмен анализ. Обновете резултатите.");
  }
  return repository.saveExpenseControlDecision(authContext.company._id, authContext.user._id, {
    fingerprint, month: body.month, status: body.status, note: (body.note || "").trim()
  });
}

module.exports = { getExpenseControlPeriod, getExpenseControlAnalysis, getExpenseControlOverview, getExpenseControlPrices, updateExpenseControlDecision };
