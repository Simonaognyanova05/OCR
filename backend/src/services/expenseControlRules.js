const { createHash } = require("node:crypto");
const { HttpError } = require("../utils/httpError");

const ruleVersion = 1;
const priceIncreaseThreshold = 0.15;
const minimumPriceImpact = 5;
const currencies = new Set(["BGN", "EUR", "USD"]);
const finalizedStatuses = new Set(["approved", "exported"]);
const maxItemRows = 50000;

function round(value, digits = 2) {
  return Number(value.toFixed(digits));
}

function normalizeText(value) {
  return typeof value === "string"
    ? value.normalize("NFKC").toLocaleLowerCase("bg-BG").replace(/[^\p{L}\p{N}]+/gu, " ").trim()
    : "";
}

function supplierKey(data) {
  const taxId = typeof data.supplierVatNumber === "string"
    ? data.supplierVatNumber.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
  if (taxId) return `tax:${taxId.replace(/^BG(?=\d{9,10}$)/, "")}`;
  const name = normalizeText(data.supplierName);
  return name ? `name:${name}` : null;
}

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isPositive(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function netAmount(data) {
  return isPositive(data.netAmount) && isPositive(data.totalAmount) && data.netAmount <= data.totalAmount + 0.02
    ? round(data.netAmount) : null;
}

function normalizeUnit(value) {
  const unit = normalizeText(value);
  const aliases = {
    "бр": "бр", "брой": "бр", "броя": "бр", "pcs": "бр", "pc": "бр",
    "кг": "кг", "kg": "кг", "л": "л", "l": "л",
    "месец": "месец", "месеца": "месец", "month": "месец",
    "час": "час", "часа": "час", "hour": "час"
  };
  return aliases[unit] || unit;
}

function documentEvidence(document) {
  const data = document.data;
  return {
    sourceType: "document",
    documentId: String(document._id),
    documentNumber: data.documentNumber || null,
    issueDate: data.issueDate,
    supplierName: data.supplierName || null,
    supplierVatNumber: data.supplierVatNumber || null,
    documentType: data.documentType,
    totalAmount: data.totalAmount,
    netAmount: netAmount(data),
    currency: data.currency
  };
}

function itemEvidence(document, item, index) {
  const validRow = isPositive(item.quantity) && isPositive(item.unitPrice) && isPositive(item.totalPrice)
    && Math.abs(item.quantity * item.unitPrice - item.totalPrice) <= 0.02;
  const unit = normalizeUnit(item.unit);
  const validVatRate = typeof item.vatRate === "number" && Number.isFinite(item.vatRate)
    && item.vatRate >= 0 && item.vatRate <= 100;
  let normalizedUnitPrice = null;
  if (validRow && unit && normalizeText(item.name)) {
    if (item.priceBasis === "net") normalizedUnitPrice = item.unitPrice;
    if (item.priceBasis === "gross" && validVatRate) normalizedUnitPrice = item.unitPrice / (1 + item.vatRate / 100);
  }

  return {
    ...documentEvidence(document),
    itemIndex: index,
    itemName: typeof item.name === "string" ? item.name : "",
    quantity: typeof item.quantity === "number" ? item.quantity : null,
    unit: unit || null,
    unitPrice: typeof item.unitPrice === "number" ? item.unitPrice : null,
    totalPrice: typeof item.totalPrice === "number" ? item.totalPrice : null,
    priceBasis: ["net", "gross"].includes(item.priceBasis) ? item.priceBasis : "unknown",
    vatRate: validVatRate ? item.vatRate : null,
    normalizedUnitPrice: normalizedUnitPrice === null ? null : round(normalizedUnitPrice, 6),
    comparable: normalizedUnitPrice !== null
  };
}

function fingerprint(type, documentId, evidence, details) {
  return createHash("sha256").update(JSON.stringify({ ruleVersion, type, documentId, evidence, details })).digest("hex");
}

function makeAlert(type, current, evidence, estimatedAmount, details, title, explanation) {
  const amount = estimatedAmount === null ? null : round(Math.max(0, estimatedAmount));
  return {
    fingerprint: fingerprint(type, current.documentId, evidence, details),
    type,
    title,
    explanation,
    documentId: current.documentId,
    supplierName: current.supplierName,
    issueDate: current.issueDate,
    currency: current.currency,
    estimatedAmount: amount,
    estimateBasis: "net",
    evidence,
    details,
    status: "open",
    note: "",
    decidedAt: null
  };
}

function addToGroup(groups, key, value) {
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(value);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function findDuplicates(documents, month, alerts) {
  const groups = new Map();
  const deliveryGroups = new Map();
  const duplicateIds = new Set();
  for (const document of documents) {
    const data = document.data;
    // Receipt and invoice for the same delivery are not treated as duplicate copies.
    const number = typeof data.documentNumber === "string" ? data.documentNumber.trim().toUpperCase() : "";
    if (!number) continue;
    const key = JSON.stringify([supplierKey(data), data.documentType, number, data.issueDate, data.currency, round(data.totalAmount)]);
    addToGroup(groups, key, document);
    const items = Array.isArray(data.items) ? data.items : [];
    if (data.documentType === "invoice" && items.length && items.every((item) => normalizeText(item?.name)
      && isPositive(item?.quantity) && isPositive(item?.unitPrice) && isPositive(item?.totalPrice))) {
      const signature = items.map((item) => JSON.stringify([normalizeText(item.name), item.quantity,
        normalizeUnit(item.unit), item.unitPrice, item.totalPrice, item.priceBasis || "unknown", item.vatRate ?? null])).sort();
      addToGroup(deliveryGroups, JSON.stringify([supplierKey(data), data.issueDate, data.currency, round(data.totalAmount), signature]), document);
    }
  }
  for (const group of groups.values()) {
    const original = group[0];
    for (const duplicate of group.slice(1)) {
      duplicateIds.add(String(duplicate._id));
      if (!duplicate.data.issueDate.startsWith(month)) continue;
      const current = documentEvidence(duplicate);
      alerts.push(makeAlert("duplicate", current, [documentEvidence(original), current], netAmount(duplicate.data),
        { matchedBy: "supplier_type_number_date_currency_total" }, "Възможен дубликат на фактура или бележка",
        "Два записа имат еднакви доставчик, тип, номер, дата, валута и крайна сума. Проверете оригиналите преди плащане; това не доказва двойно плащане."));
    }
  }
  for (const group of deliveryGroups.values()) {
    const original = group[0];
    for (const duplicate of group.slice(1)) {
      if (duplicateIds.has(String(duplicate._id))) continue;
      duplicateIds.add(String(duplicate._id));
      if (!duplicate.data.issueDate.startsWith(month)) continue;
      const current = documentEvidence(duplicate);
      const evidence = [original, duplicate].flatMap((document) => document.data.items.map((item, index) => itemEvidence(document, item, index)));
      alerts.push(makeAlert("duplicate", current, evidence, netAmount(duplicate.data),
        { matchedBy: "supplier_date_currency_total_identical_rows" }, "Възможно повторно фактурирана доставка",
        "Фактури с различни номера имат еднакви доставчик, дата, валута, сума и редове (артикули, количества и цени). Проверете доставките и оригиналите; отделни реални доставки са възможни. Това не доказва двойно плащане."));
    }
  }
  return duplicateIds;
}

function findPriceIncreases(documents, month, duplicateIds, alerts) {
  const groups = new Map();
  const prices = [];
  for (const document of documents) {
    const items = Array.isArray(document.data.items) ? document.data.items : [];
    for (const [index, item] of items.entries()) {
      const point = itemEvidence(document, item || {}, index);
      prices.push(point);
      if (!point.comparable || duplicateIds.has(point.documentId)) continue;
      const key = JSON.stringify([supplierKey(document.data), document.data.documentType, normalizeText(point.itemName), point.unit, point.currency]);
      addToGroup(groups, key, point);
    }
  }
  for (const group of groups.values()) {
    const pricesByDocument = new Map();
    for (const point of group) {
      if (!pricesByDocument.has(point.documentId)) pricesByDocument.set(point.documentId, new Set());
      pricesByDocument.get(point.documentId).add(point.normalizedUnitPrice);
    }
    // Several different prices for the same item/unit in one invoice may mean
    // separate lots or discounts. Do not pick an arbitrary row as a baseline.
    const comparableGroup = group.filter((point) => {
      if (pricesByDocument.get(point.documentId).size === 1) return true;
      point.comparable = false;
      point.comparisonReason = "multiple_prices_in_document";
      return false;
    });
    // Documents are sorted by issue date, then id. Rows of the same day are not a historical baseline.
    const earlierDocuments = new Map();
    let datePoints = [];
    let previousDate = null;
    for (const current of comparableGroup) {
      if (current.issueDate !== previousDate) {
        for (const point of datePoints) {
          earlierDocuments.delete(point.documentId);
          earlierDocuments.set(point.documentId, point);
          if (earlierDocuments.size > 3) earlierDocuments.delete(earlierDocuments.keys().next().value);
        }
        datePoints = [];
        previousDate = current.issueDate;
      }
      datePoints.push(current);
      if (!current.issueDate.startsWith(month)) continue;
      const baseline = [...earlierDocuments.values()].slice(-3);
      if (!baseline.length) continue;
      const baselineUnitPrice = median(baseline.map((point) => point.normalizedUnitPrice));
      const difference = current.normalizedUnitPrice - baselineUnitPrice;
      const increase = difference / baselineUnitPrice;
      const impact = difference * current.quantity;
      if (increase + 1e-8 < priceIncreaseThreshold || impact + 1e-8 < minimumPriceImpact) continue;
      alerts.push(makeAlert("price_increase", current, [...baseline, current], impact,
        { baselineUnitPrice: round(baselineUnitPrice, 6), currentUnitPrice: current.normalizedUnitPrice,
          increasePercent: round(increase * 100), quantity: current.quantity, unit: current.unit, baselineDocuments: baseline.length },
        `Увеличение на единична цена: ${round(increase * 100)}%`,
        "Сравнение без ДДС с медианата на последните до три по-ранни документа за същия доставчик, артикул, мерна единица и валута. Ефектът е разликата по текущото количество; проверете отстъпки и условия на доставката."));
    }
  }
  return prices.sort((a, b) => b.issueDate.localeCompare(a.issueDate) || a.documentId.localeCompare(b.documentId) || a.itemIndex - b.itemIndex);
}

function recurringKey(document) {
  const items = document.data.items;
  if (!Array.isArray(items) || !items.length || items.some((item) => !normalizeText(item?.name) || !isPositive(item?.quantity))) return null;
  const signature = items.map((item) => JSON.stringify([normalizeText(item.name), item.quantity, normalizeUnit(item.unit)])).sort();
  return JSON.stringify([supplierKey(document.data), document.data.currency, signature]);
}

function findFrequencyAnomalies(documents, month, duplicateIds, alerts) {
  const groups = new Map();
  for (const document of documents) {
    if (document.data.documentType !== "invoice" || duplicateIds.has(String(document._id))) continue;
    const key = recurringKey(document);
    if (key) addToGroup(groups, key, document);
  }
  const [year, monthNumber] = month.split("-").map(Number);
  const previousMonths = [3, 2, 1].map((offset) => new Date(Date.UTC(year, monthNumber - 1 - offset, 1)).toISOString().slice(0, 7));
  for (const group of groups.values()) {
    const baseline = previousMonths.map((value) => group.filter((document) => document.data.issueDate.startsWith(value)));
    if (baseline.some((values) => values.length !== 1)) continue;
    const currentDocuments = group.filter((document) => document.data.issueDate.startsWith(month));
    for (const document of currentDocuments.slice(1)) {
      const current = documentEvidence(document);
      alerts.push(makeAlert("billing_frequency", current,
        [...baseline.flat().map(documentEvidence), documentEvidence(currentDocuments[0]), current], netAmount(document.data),
        { expectedMonthlyCount: 1, currentMonthlyCount: currentDocuments.length }, "Необичайно повтарящо се фактуриране",
        "За същите артикули и количества е имало по една фактура във всеки от предходните три месеца, а сега има повече. Проверете периода на услугата и допълнителните доставки; това не доказва неизползван абонамент."));
    }
  }
}

function findContractMismatches(documents, contracts, companyName, month, duplicateIds, alerts) {
  const company = normalizeText(companyName);
  if (!company) return;
  const bySupplier = new Map();
  for (const contract of contracts) {
    const data = contract.data || {};
    if (contract.status !== "extracted" || !["Lease", "Service", "Supplier", "License"].includes(data.contractType)
      || !isDate(data.startDate) || !isDate(data.endDate) || data.startDate > data.endDate) continue;
    const partyA = normalizeText(data.partyA);
    const partyB = normalizeText(data.partyB);
    const supplier = partyA === company ? partyB : partyB === company ? partyA : null;
    if (supplier && supplier !== company) addToGroup(bySupplier, supplier, contract);
  }
  for (const document of documents) {
    if (!document.data.issueDate.startsWith(month) || document.data.documentType !== "invoice" || duplicateIds.has(String(document._id))) continue;
    const candidates = (bySupplier.get(normalizeText(document.data.supplierName)) || [])
      .filter((contract) => contract.data.currency === document.data.currency);
    const date = document.data.issueDate;
    if (candidates.some(({ data }) => data.startDate <= date && (data.endDate >= date || data.renewsAutomatically === true))) continue;
    const expired = candidates.filter(({ data }) => data.endDate < date && data.renewsAutomatically === false)
      .sort((a, b) => b.data.endDate.localeCompare(a.data.endDate) || String(a._id).localeCompare(String(b._id)))[0];
    if (!expired) continue;
    const current = documentEvidence(document);
    const contractEvidence = {
      sourceType: "contract", contractId: String(expired._id), title: expired.data.title || "Договор",
      partyA: expired.data.partyA, partyB: expired.data.partyB, startDate: expired.data.startDate,
      endDate: expired.data.endDate, renewsAutomatically: false, currency: expired.data.currency
    };
    alerts.push(makeAlert("expired_contract", current, [contractEvidence, current], netAmount(document.data),
      { contractEndDate: expired.data.endDate }, "Фактура след края на договор",
      "Датата на фактурата е след края на договор без автоматично подновяване със същите страни и валута. Проверете анекси и периода на доставката. Договорните данни са извлечени с AI и изискват проверка."));
  }
}

function analyzeExpenses(documents, contracts, { month, dateFrom, dateTo, historyFrom, companyName }) {
  const eligible = documents.filter((document) => finalizedStatuses.has(document.status)
    && document.data && ["invoice", "receipt"].includes(document.data.documentType)
    && isDate(document.data.issueDate) && document.data.issueDate >= historyFrom && document.data.issueDate <= dateTo
    && isPositive(document.data.totalAmount) && currencies.has(document.data.currency) && supplierKey(document.data))
    .sort((a, b) => a.data.issueDate.localeCompare(b.data.issueDate) || String(a._id).localeCompare(String(b._id)));
  const rowCount = eligible.reduce((sum, document) => sum + (Array.isArray(document.data.items) ? document.data.items.length : 0), 0);
  if (rowCount > maxItemRows) throw new HttpError(422, "Анализът надхвърля 50 000 реда. Намалете обема на историята преди повторен анализ.");
  const alerts = [];
  const duplicateIds = findDuplicates(eligible, month, alerts);
  const prices = findPriceIncreases(eligible, month, duplicateIds, alerts);
  findFrequencyAnomalies(eligible, month, duplicateIds, alerts);
  findContractMismatches(eligible, contracts, companyName, month, duplicateIds, alerts);

  return {
    alerts: alerts.sort((a, b) => b.issueDate.localeCompare(a.issueDate) || a.fingerprint.localeCompare(b.fingerprint)),
    prices,
    coverage: {
      checkedDocuments: eligible.filter((document) => document.data.issueDate >= dateFrom).length,
      historyDocuments: eligible.length,
      excludedDocuments: documents.length - eligible.length,
      itemRows: prices.length,
      comparableItemRows: prices.filter((point) => point.comparable).length,
      priceIncreaseThresholdPercent: priceIncreaseThreshold * 100,
      minimumPriceImpact,
      historyFrom,
      dateTo
    }
  };
}

function summarizeAlerts(alerts) {
  function amountsFor(statuses) {
    const byDocument = new Map();
    for (const alert of alerts) {
      if (!statuses.includes(alert.status) || alert.estimatedAmount === null) continue;
      const key = `${alert.currency}:${alert.documentId}`;
      if (!byDocument.has(key)) byDocument.set(key, { currency: alert.currency, prices: 0, other: 0, cap: null });
      const value = byDocument.get(key);
      if (alert.type === "price_increase") value.prices += alert.estimatedAmount;
      else value.other = Math.max(value.other, alert.estimatedAmount);
      const current = alert.evidence.find((point) => point.documentId === alert.documentId);
      value.cap = current?.netAmount ?? value.cap;
    }
    const totals = new Map();
    for (const value of byDocument.values()) {
      const amount = Math.max(value.prices, value.other);
      const capped = value.cap === null ? amount : Math.min(value.cap, amount);
      totals.set(value.currency, (totals.get(value.currency) || 0) + capped);
    }
    return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount: round(amount) }));
  }
  return {
    total: alerts.length,
    open: alerts.filter((alert) => alert.status === "open").length,
    confirmed: alerts.filter((alert) => alert.status === "confirmed").length,
    dismissed: alerts.filter((alert) => alert.status === "dismissed").length,
    estimatedExposure: amountsFor(["open", "confirmed"]),
    confirmedExposure: amountsFor(["confirmed"]),
    unquantified: alerts.filter((alert) => alert.status !== "dismissed" && alert.estimatedAmount === null).length
  };
}

module.exports = { analyzeExpenses, summarizeAlerts, normalizeText };
