const test = require("node:test");
const assert = require("node:assert/strict");
const { reconcileExpenseAmounts } = require("../src/utils/reconcileExpenseAmounts");
const { sanitizeDocumentDataForStorage } = require("../src/utils/documentSanitizer");
const { applyReviewRules } = require("../src/services/reviewService");

const source = "QTY TAX UNIT PRICE TOTAL\n2 0% $30.00 $60.00\n1 0% $40.00 $40.00\nSUB TOTAL : $100.00\nSHIPPING : $10.00\nTOTAL : $110.00\nPAID $0.00";

function invoice(overrides = {}) {
  return { documentType: "invoice", documentNumber: "TEST-1", issueDate: "2026-01-01", supplierName: "Supplier", supplierVatNumber: "BG123456789",
    recipientName: "Client", recipientVatNumber: "BG987654321", currency: null, currencySymbol: "$", paymentMethod: "bank_transfer", confidence: 0.95,
    totalAmount: 110, netAmount: null, vatAmount: null,
    items: [
      { name: "A", quantity: 2, unit: "pcs", unitPrice: 30, totalPrice: 60, vatRate: 0, priceBasis: "net" },
      { name: "B", quantity: 1, unit: "pcs", unitPrice: 40, totalPrice: 40, vatRate: 0, priceBasis: "net" }
    ], ...overrides };
}

test("zero VAT and net including shipping derive from complete matching source evidence", () => {
  const input = invoice();
  const result = reconcileExpenseAmounts(input, [source]);
  assert.equal(result.netAmount, 110);
  assert.equal(result.vatAmount, 0);
  assert.equal(result.currency, null);
  assert.equal(input.netAmount, null);
  assert.deepEqual(result.amountReconciliation, { method: "zero_vat_subtotal_shipping", subtotalAmount: 100, shippingAmount: 10, totalAmount: 110, sourceRowCount: 2 });
  const unconfirmed = applyReviewRules(result);
  assert.deepEqual(unconfirmed.reviewReasons, ["currency_missing"]);
  const confirmed = applyReviewRules({ ...result, currency: "USD" });
  assert.equal(confirmed.needsReview, false);
  assert.equal(confirmed.netAmount, 110);
  assert.equal(confirmed.vatAmount, 0);
});

test("a model's intermediate subtotal is corrected only with matching full-document zero-VAT proof", () => {
  assert.equal(reconcileExpenseAmounts(invoice({ netAmount: 100 }), [source]).netAmount, 110);
  assert.equal(reconcileExpenseAmounts(invoice({ netAmount: 75 }), [source]).netAmount, 75);
  assert.equal(reconcileExpenseAmounts(invoice({ totalAmount: null }), [source]).totalAmount, 110);
  assert.equal(reconcileExpenseAmounts(invoice({ totalAmount: 125 }), [source]).totalAmount, 125);
});

test("printed European and thousands-separated amounts are reconciled as integer cents", () => {
  const input = invoice({ totalAmount: 14140.37, items: [{ name: "A", quantity: 1, unitPrice: 12992.81, totalPrice: 12992.81, vatRate: 0 }] });
  for (const summary of [
    "SUB TOTAL : $12,992.81\nSHIPPING : $1,147.56\nTOTAL : $14,140.37\n0%",
    "SUB TOTAL : €12.992,81\nSHIPPING : €1.147,56\nTOTAL : €14.140,37\n0%",
    "SUB TOTAL : 12 992,81\nSHIPPING : 1 147,56\nTOTAL : 14 140,37\n0%"
  ]) {
    const result = reconcileExpenseAmounts(input, [summary]);
    assert.equal(result.netAmount, 14140.37);
    assert.equal(result.vatAmount, 0);
  }
});

test("unknown or conflicting VAT/amounts are not replaced by default zero values", () => {
  const cases = [
    [invoice(), source.replaceAll("0%", "")],
    [invoice(), source.replace("0%", "20%")],
    [invoice(), source.replace("$110.00", "$115.00")],
    [invoice(), source.replace("SHIPPING : $", "SHIPPING : CAD ")],
    [invoice(), source + "\nDISCOUNT : $0.00"],
    [invoice(), source + "\nSUB TOTAL : $90.00"],
    [invoice(), source.replace("SHIPPING : $10.00", "")],
    [invoice({ vatAmount: 20 }), source],
    [invoice({ items: invoice().items.slice(0, 1) }), source],
    [invoice({ items: invoice().items.map((item) => ({ ...item, vatRate: null })) }), source]
  ];
  for (const [input, text] of cases) assert.equal(reconcileExpenseAmounts(input, [text]), input);
  const input = invoice();
  assert.equal(reconcileExpenseAmounts(input, [source, ""]), input);
});

test("reconciliation evidence and dollar hints survive storage but stale/unknown metadata is discarded", () => {
  const result = reconcileExpenseAmounts(invoice(), [source]);
  const sanitized = sanitizeDocumentDataForStorage(result);
  assert.deepEqual(sanitized.amountReconciliation, result.amountReconciliation);
  assert.equal(sanitized.currencySymbol, "$");
  assert.equal(sanitizeDocumentDataForStorage({ ...result, netAmount: 100 }).amountReconciliation, null);
  assert.equal(sanitizeDocumentDataForStorage({ ...result, vatAmount: 1 }).amountReconciliation, null);
  assert.equal(sanitizeDocumentDataForStorage({ ...result, items: [] }).amountReconciliation, null);
  assert.equal(sanitizeDocumentDataForStorage({ ...result, currencySymbol: "<script>" }).currencySymbol, null);
});
