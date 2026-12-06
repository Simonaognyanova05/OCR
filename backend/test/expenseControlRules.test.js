const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzeExpenses, summarizeAlerts } = require("../src/services/expenseControlRules");
const { getExpenseControlPeriod } = require("../src/services/expenseControlService");
const { sanitizeDocumentDataForStorage } = require("../src/utils/documentSanitizer");
const { renderExpenseControlReport } = require("../src/services/expenseControlReportService");

function row(price = 10, quantity = 10, overrides = {}) {
  return { name: "Хостинг услуга", quantity, unit: "бр.", unitPrice: price, totalPrice: price * quantity, priceBasis: "net", vatRate: 20, ...overrides };
}

function invoice(id, date, overrides = {}, items = [row()]) {
  const net = items.reduce((sum, item) => sum + item.unitPrice * item.quantity / (item.priceBasis === "gross" ? 1 + (item.vatRate || 0) / 100 : 1), 0);
  return {
    _id: id, status: "approved",
    data: { documentType: "invoice", documentNumber: id, issueDate: date, supplierName: "Доставчик ООД",
      supplierVatNumber: "BG123456789", currency: "EUR", netAmount: net, totalAmount: net * 1.2, ...overrides, items }
  };
}

function analyze(documents, contracts = []) {
  return analyzeExpenses(documents, contracts, { ...getExpenseControlPeriod("2026-11"), companyName: "Клиент ООД" });
}

function contract(overrides = {}) {
  return { _id: "contract-1", status: "extracted", data: { title: "Хостинг", contractType: "Service", partyA: "Клиент ООД",
    partyB: "Доставчик ООД", startDate: "2026-01-01", endDate: "2026-10-31", renewsAutomatically: false, currency: "EUR", ...overrides } };
}

test("price control uses net unit prices and actual current quantity with source rows", () => {
  const result = analyze([
    invoice("old", "2026-10-10", {}, [row(10, 10)]),
    invoice("current", "2026-11-10", {}, [row(12, 20)])
  ]);
  assert.equal(result.alerts.length, 1);
  const alert = result.alerts[0];
  assert.equal(alert.type, "price_increase");
  assert.equal(alert.details.increasePercent, 20);
  assert.equal(alert.estimatedAmount, 40);
  assert.equal(alert.estimateBasis, "net");
  assert.deepEqual(alert.evidence.map((point) => [point.documentId, point.itemIndex, point.unitPrice]), [["old", 0, 10], ["current", 0, 12]]);
  assert.equal(result.coverage.checkedDocuments, 1);
  assert.equal(result.coverage.historyDocuments, 2);
});

test("quantity increases and VAT changes alone do not look like price increases", () => {
  assert.equal(analyze([invoice("old", "2026-10-01"), invoice("new", "2026-11-01", {}, [row(10, 100)])]).alerts.length, 0);
  const result = analyze([
    invoice("old", "2026-10-01", {}, [row(10.9, 10, { priceBasis: "gross", vatRate: 9 })]),
    invoice("new", "2026-11-01", {}, [row(12, 10, { priceBasis: "gross", vatRate: 20 })])
  ]);
  assert.equal(result.alerts.length, 0);
  assert.ok(result.prices.every((point) => point.normalizedUnitPrice === 10));
});

test("gross prices normalize to net without mixing currencies, suppliers, units or items", () => {
  const old = invoice("old", "2026-10-01");
  const current = invoice("new", "2026-11-01", {}, [row(14.4, 10, { priceBasis: "gross", vatRate: 20 })]);
  assert.equal(analyze([old, current]).alerts[0].estimatedAmount, 20);
  for (const currentInvoice of [
    invoice("new", "2026-11-01", { currency: "BGN" }, [row(15)]),
    invoice("new", "2026-11-01", { supplierVatNumber: "BG987654321" }, [row(15)]),
    invoice("new", "2026-11-01", {}, [row(15, 10, { unit: "kg" })]),
    invoice("new", "2026-11-01", {}, [row(15, 10, { name: "Друга услуга" })])
  ]) assert.equal(analyze([old, currentInvoice]).alerts.length, 0);
});

test("incomplete legacy rows and inconsistent arithmetic remain visible but cannot raise price alarms", () => {
  const invalidRows = [
    row(15, 10, { unit: null }), row(15, 10, { priceBasis: "unknown" }),
    row(15, 10, { priceBasis: "gross", vatRate: null }), row(15, 10, { totalPrice: 10 }),
    row(15, 0), row(15, -10), row(15, 10, { name: "" })
  ];
  for (const invalid of invalidRows) {
    const result = analyze([invoice("old", "2026-10-01"), invoice("new", "2026-11-01", { totalAmount: 180 }, [invalid])]);
    assert.equal(result.alerts.length, 0);
    const point = result.prices.find((value) => value.documentId === "new");
    assert.ok(point);
    assert.equal(point.comparable, false);
  }
});

test("price baseline is the median of last three distinct strictly earlier documents", () => {
  const result = analyze([
    invoice("older", "2026-07-01", {}, [row(1)]),
    invoice("a", "2026-08-01", {}, [row(10)]),
    invoice("b", "2026-09-01", {}, [row(100)]),
    invoice("c", "2026-10-01", {}, [row(11)]),
    invoice("d", "2026-11-01", {}, [row(13.2)]),
    invoice("e", "2026-11-01", {}, [row(13.2, 20)])
  ]);
  const prices = result.alerts.filter((alert) => alert.type === "price_increase");
  assert.equal(prices.length, 2);
  assert.ok(prices.every((alert) => alert.details.baselineUnitPrice === 11));
  assert.ok(prices.every((alert) => alert.details.baselineDocuments === 3));
  assert.ok(prices.every((alert) => alert.evidence.slice(0, -1).every((point) => point.issueDate < "2026-11-01")));
});

test("price thresholds suppress tiny changes and ambiguous multi-price invoice rows", () => {
  assert.equal(analyze([invoice("old", "2026-10-01"), invoice("new", "2026-11-01", {}, [row(11.49)])]).alerts.length, 0);
  assert.equal(analyze([invoice("old", "2026-10-01", {}, [row(10, 1)]), invoice("new", "2026-11-01", {}, [row(12, 1)])]).alerts.length, 0);
  assert.equal(analyze([invoice("old", "2026-10-01"), invoice("new", "2026-11-01", {}, [row(11.5)])]).alerts[0].estimatedAmount, 15);
  const ambiguous = analyze([invoice("old", "2026-10-01", {}, [row(5), row(10)]), invoice("new", "2026-11-01", {}, [row(15)])]);
  assert.equal(ambiguous.alerts.length, 0);
  assert.equal(ambiguous.prices.filter((point) => point.comparisonReason === "multiple_prices_in_document").length, 2);
});

test("duplicate copies yield one effect per additional copy and never imply a payment", () => {
  const result = analyze([invoice("a", "2026-11-05", { documentNumber: "INV-1" }), invoice("b", "2026-11-05", { documentNumber: "INV-1" }), invoice("c", "2026-11-05", { documentNumber: "INV-1" })]);
  assert.equal(result.alerts.length, 2);
  assert.ok(result.alerts.every((alert) => alert.type === "duplicate" && alert.estimatedAmount === 100));
  assert.ok(result.alerts.every((alert) => /не доказва двойно плащане/.test(alert.explanation)));
  assert.deepEqual(summarizeAlerts(result.alerts).estimatedExposure, [{ currency: "EUR", amount: 200 }]);
  const invoiceAndReceipt = analyze([invoice("a", "2026-11-05", { documentNumber: "INV-1" }), invoice("b", "2026-11-05", { documentNumber: "INV-1", documentType: "receipt" })]);
  assert.equal(invoiceAndReceipt.alerts.length, 0);
});

test("different invoice numbers with identical dated delivery rows show exact row evidence", () => {
  const result = analyze([invoice("a", "2026-11-05"), invoice("b", "2026-11-05")]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].details.matchedBy, "supplier_date_currency_total_identical_rows");
  assert.deepEqual(result.alerts[0].evidence.map((point) => point.itemIndex), [0, 0]);
  assert.equal(analyze([invoice("a", "2026-11-05"), invoice("b", "2026-11-05", {}, [row(10, 10, { name: "Друга доставка" })])]).alerts.length, 0);
});

test("recurring billing requires all three immediately preceding monthly observations", () => {
  const baseline = [invoice("aug", "2026-08-10"), invoice("sep", "2026-09-10"), invoice("oct", "2026-10-10")];
  const current = [invoice("nov1", "2026-11-10"), invoice("nov2", "2026-11-20")];
  const alerts = analyze([...baseline, ...current]).alerts;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].type, "billing_frequency");
  assert.equal(alerts[0].evidence.length, 5);
  assert.equal(analyze([...baseline.slice(1), ...current]).alerts.length, 0);
  assert.equal(analyze([...baseline, current[0], invoice("nov2", "2026-11-20", {}, [row(10, 20)])]).alerts.length, 0);
});

test("expired contract matching respects parties, currency, renewal and newer agreements", () => {
  const documents = [invoice("nov", "2026-11-10")];
  const result = analyze(documents, [contract()]);
  assert.equal(result.alerts[0].type, "expired_contract");
  assert.equal(result.alerts[0].evidence[0].contractId, "contract-1");
  for (const changed of [{ renewsAutomatically: true }, { renewsAutomatically: null }, { currency: "USD" }, { partyA: "Друг клиент" }, { endDate: "invalid" }]) {
    assert.equal(analyze(documents, [contract(changed)]).alerts.length, 0);
  }
  assert.equal(analyze(documents, [contract(), { ...contract({ startDate: "2026-11-01", endDate: "2027-10-31" }), _id: "new-contract" }]).alerts.length, 0);
});

test("analysis excludes drafts, credit notes, invalid dates, unsupported currencies and other periods", () => {
  const documents = [invoice("old", "2026-10-01")];
  documents.push({ ...invoice("draft", "2026-11-01", {}, [row(20)]), status: "needs_review" });
  documents.push(invoice("credit", "2026-11-01", { totalAmount: -100 }));
  documents.push(invoice("invalid", "2026-11-31"));
  documents.push(invoice("future", "2026-12-01"));
  documents.push(invoice("currency", "2026-11-01", { currency: "GBP" }));
  documents.push(invoice("unknown", "2026-11-01", { supplierName: null, supplierVatNumber: null }));
  const result = analyze(documents);
  assert.equal(result.alerts.length, 0);
  assert.equal(result.coverage.checkedDocuments, 0);
  assert.equal(result.coverage.excludedDocuments, 6);
});

test("fingerprints survive input ordering and export status but change with evidence", () => {
  const old = invoice("old", "2026-10-01");
  const current = invoice("current", "2026-11-01", {}, [row(12)]);
  const original = analyze([old, current]).alerts[0].fingerprint;
  assert.equal(analyze([{ ...current, status: "exported" }, old]).alerts[0].fingerprint, original);
  assert.notEqual(analyze([old, invoice("current", "2026-11-01", {}, [row(13)])]).alerts[0].fingerprint, original);
});

test("summary separates currencies and avoids overlapping invoice estimates", () => {
  const make = (type, amount, status = "open", currency = "EUR", documentId = "doc") => ({ type, estimatedAmount: amount, status, currency, documentId, evidence: [{ documentId, netAmount: 100 }] });
  const summary = summarizeAlerts([make("price_increase", 30), make("price_increase", 20), make("expired_contract", 100),
    make("duplicate", 500, "dismissed"), make("duplicate", 80, "confirmed", "BGN"), make("duplicate", null, "open", "USD")]);
  assert.deepEqual(summary.estimatedExposure, [{ currency: "BGN", amount: 80 }, { currency: "EUR", amount: 100 }]);
  assert.deepEqual(summary.confirmedExposure, [{ currency: "BGN", amount: 80 }]);
  assert.equal(summary.unquantified, 1);
  assert.equal(summary.confirmed, 1);
});

test("missing net amounts stay unquantified rather than being manufactured", () => {
  const result = analyze([invoice("a", "2026-11-05", { netAmount: null }), invoice("b", "2026-11-05", { netAmount: null })]);
  assert.equal(result.alerts[0].estimatedAmount, null);
  assert.deepEqual(summarizeAlerts(result.alerts).estimatedExposure, []);
});

test("item metadata sanitation preserves explicit facts and safe legacy defaults", () => {
  const result = sanitizeDocumentDataForStorage({ items: [row(), row(10, 1, { unit: { bad: true }, vatRate: 120, priceBasis: "guess", secret: "not-kept" }), { name: "Legacy", quantity: 1, unitPrice: 10, totalPrice: 10 }] });
  assert.equal(result.items[0].unit, "бр.");
  assert.equal(result.items[0].vatRate, 20);
  assert.equal(result.items[1].unit, null);
  assert.equal(result.items[1].vatRate, null);
  assert.equal(result.items[1].priceBasis, "unknown");
  assert.equal(result.items[1].secret, undefined);
  assert.equal(result.items[2].priceBasis, "unknown");
});

test("monthly PDF renders the real analysis without mutating source accounting status", async () => {
  const source = [invoice("old", "2026-10-01"), invoice("current", "2026-11-01", {}, [row(12)])];
  const result = analyze(source);
  const buffer = await renderExpenseControlReport({ ...getExpenseControlPeriod("2026-11"), ...result, generatedAt: "2026-11-15T12:00:00Z", summary: summarizeAlerts(result.alerts) }, "Клиент ООД");
  assert.equal(buffer.subarray(0, 5).toString(), "%PDF-");
  assert.ok(buffer.length > 1000);
  assert.ok(source.every((document) => document.status === "approved"));
});
