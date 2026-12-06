const test = require("node:test");
const assert = require("node:assert/strict");
const { Types } = require("mongoose");
const Document = require("../src/models/Document");
const { summarizeDocumentAvailability } = require("../src/utils/expenseControlAvailability");
const { getExpenseControlAvailability } = require("../src/services/expenseControlRepository");

function group(month, status, count) { return { _id: { month, status }, count }; }

test("an empty current month suggests the latest approved issue month, not the upload month", () => {
  const result = summarizeDocumentAvailability([
    group("2026-08", "approved", 1), group("2026-08", "exported", 2), group("2026-09", "needs_review", 4)
  ], "2026-11");
  assert.equal(result.selectedMonth.totalDocuments, 0);
  assert.equal(result.suggestedMonth, "2026-08");
  assert.equal(result.totals.totalDocuments, 7);
  assert.equal(result.totals.approvedDocuments, 3);
  assert.equal(result.totals.needsReviewDocuments, 4);
});

test("draft-only documents are counted and suggested without being represented as approved", () => {
  const result = summarizeDocumentAvailability([group("2026-08", "needs_review", 1)], "2026-11");
  assert.equal(result.suggestedMonth, "2026-08");
  assert.equal(result.months[0].totalDocuments, 1);
  assert.equal(result.months[0].approvedDocuments, 0);
  assert.equal(result.months[0].needsReviewDocuments, 1);
});

test("selected months with documents remain selected and undated uploads remain visible", () => {
  const result = summarizeDocumentAvailability([
    group("2026-08", "approved", 5), group("2026-11", "needs_review", 1), group(null, "uploaded", 3), group(null, "failed", 1)
  ], "2026-11");
  assert.equal(result.suggestedMonth, "2026-11");
  assert.equal(result.selectedMonth.totalDocuments, 1);
  assert.equal(result.undated.totalDocuments, 4);
  assert.equal(result.totals.totalDocuments, 10);
});

test("availability bounds month suggestions while preserving totals and empty-company behavior", () => {
  const groups = Array.from({ length: 40 }, (_, index) => group(new Date(Date.UTC(2026, 10 - index, 1)).toISOString().slice(0, 7), "approved", 1));
  const result = summarizeDocumentAvailability(groups, "2026-11");
  assert.equal(result.months.length, 36);
  assert.equal(result.monthCount, 40);
  assert.equal(result.totals.totalDocuments, 40);
  const empty = summarizeDocumentAvailability([], "2026-11");
  assert.equal(empty.suggestedMonth, "2026-11");
  assert.equal(empty.totals.totalDocuments, 0);
});

test("availability aggregation requires and explicitly casts the authenticated tenant scope", async () => {
  const originalAggregate = Document.aggregate;
  const companyId = "507f1f77bcf86cd799439011";
  const rows = [group("2026-08", "approved", 1)];
  Document.aggregate = async (pipeline) => {
    assert.ok(pipeline[0].$match.companyId instanceof Types.ObjectId);
    assert.equal(pipeline[0].$match.companyId.toString(), companyId);
    return rows;
  };
  try {
    assert.deepEqual(await getExpenseControlAvailability(companyId), rows);
    await assert.rejects(() => getExpenseControlAvailability(null), /companyId is required/);
  } finally { Document.aggregate = originalAggregate; }
});
