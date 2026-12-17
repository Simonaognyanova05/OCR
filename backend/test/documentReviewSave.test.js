const test = require("node:test");
const assert = require("node:assert/strict");
const repository = require("../src/services/documentRepository");
const { HttpError } = require("../src/utils/httpError");

test("incomplete documents can be saved for review while approval still checks their data and company scope", async () => {
  const originals = {
    findDocumentById: repository.findDocumentById,
    findPotentialDuplicateDocument: repository.findPotentialDuplicateDocument,
    updateReviewedDocument: repository.updateReviewedDocument,
    approveReviewedDocument: repository.approveReviewedDocument
  };
  const servicePath = require.resolve("../src/services/documentService");
  const saves = [];
  let approvals = 0;
  repository.findDocumentById = async (id, companyId) => {
    if (companyId !== "company-1") throw new HttpError(404, "Document not found");
    return { id, document_type: "invoice" };
  };
  repository.findPotentialDuplicateDocument = async () => null;
  repository.updateReviewedDocument = async (id, data, companyId) => {
    saves.push({ id, data, companyId });
    return { id, data, status: "needs_review" };
  };
  repository.approveReviewedDocument = async () => { approvals += 1; };
  delete require.cache[servicePath];

  try {
    const service = require(servicePath);
    const auth = { company: { _id: "company-1" }, user: { _id: "user-1" } };
    const incomplete = { documentType: "invoice", supplierName: "Supplier", confidence: 0.3 };
    const saved = await service.saveReviewedDocument("doc-1", incomplete, auth);
    assert.equal(saved.status, "needs_review");
    assert.equal(saved.data.totalAmount, null);
    assert.equal(saved.data.needsReview, true);
    assert.ok(saved.data.reviewReasons.includes("low_confidence"));
    assert.ok(saved.data.reviewReasons.includes("total_missing"));
    assert.equal(saves[0].companyId, "company-1");
    await assert.rejects(() => service.approveDocument("doc-1", incomplete, auth), (error) => error.statusCode === 400);
    assert.equal(approvals, 0);

    await assert.rejects(() => service.saveReviewedDocument("doc-1", incomplete,
      { ...auth, company: { _id: "other-company" } }), (error) => error.statusCode === 404);
    assert.equal(saves.length, 1);
  } finally {
    Object.assign(repository, originals);
    delete require.cache[servicePath];
  }
});
