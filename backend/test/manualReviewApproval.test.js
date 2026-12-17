const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const app = require("../src/app");
const User = require("../src/models/User");
const Company = require("../src/models/Company");
const Membership = require("../src/models/Membership");
const Document = require("../src/models/Document");
const { signToken } = require("../src/utils/auth");

const companyId = "507f1f77bcf86cd799439011";
const foreignCompanyId = "507f1f77bcf86cd799439012";
const userId = "507f1f77bcf86cd799439013";
const membershipId = "507f1f77bcf86cd799439014";
const documentId = "507f1f77bcf86cd799439015";

function request(server, body, token) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, path: `/api/documents/${documentId}/approve`, method: "POST",
      headers: { "Content-Type": "application/json", Connection: "close", ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}

test("manual low-confidence approval requires authentication, company access and valid accounting data", async (t) => {
  const restore = [];
  function stub(model, method, implementation) {
    const original = model[method];
    restore.push(() => { model[method] = original; });
    model[method] = implementation;
  }
  let activeCompany = companyId;
  let activeRole = "owner";
  let updates = 0;
  const data = { documentType: "invoice", documentNumber: "INV-1", issueDate: "2026-08-18",
    supplierName: "Supplier", supplierVatNumber: "BG123456789", recipientName: "Customer",
    recipientVatNumber: "BG987654321", totalAmount: 948, netAmount: 790, vatAmount: 158,
    currency: "EUR", paymentMethod: "bank_transfer", confidence: 0.72, items: [] };
  const row = { _id: documentId, companyId, uploadedBy: userId, status: "needs_review", documentType: "invoice", data };
  stub(User, "findById", async () => ({ _id: userId, email: "test@example.com", isActive: true }));
  stub(Company, "findById", async () => ({ _id: activeCompany, name: "Company" }));
  stub(Membership, "findById", async () => ({ _id: membershipId, userId, companyId: activeCompany, role: activeRole, isActive: true }));
  stub(Document, "findOne", (query) => ({
    select() { return this; },
    lean: async () => ({ _id: "duplicate-document" }),
    then(resolve, reject) { return Promise.resolve(query._id === documentId && query.companyId === companyId ? row : null).then(resolve, reject); }
  }));
  stub(Document, "findOneAndUpdate", async (query, update) => {
    assert.deepEqual(query, { _id: documentId, companyId, status: "needs_review" });
    updates += 1;
    return { ...row, ...update.$set };
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => { restore.reverse().forEach((fn) => fn()); await new Promise((resolve) => server.close(resolve)); });
  const token = () => signToken({ sub: userId, company_id: activeCompany, membership_id: membershipId });

  assert.equal((await request(server, { data, confirmLowConfidence: true })).status, 401);
  const unconfirmed = await request(server, { data }, token());
  assert.equal(unconfirmed.status, 400);
  assert.match(unconfirmed.data.error.message, /OCR увереността е ниска/);
  assert.equal(updates, 0);

  for (const role of ["owner", "accountant", "employee"]) {
    activeRole = role;
    const approved = await request(server, { data, confirmLowConfidence: true }, token());
    assert.equal(approved.status, 200);
    assert.equal(approved.data.status, "approved");
    assert.equal(approved.data.data.confidence, 0.72);
    assert.equal(approved.data.data.needsReview, false);
    assert.deepEqual(approved.data.data.reviewReasons, []);
    assert.ok(approved.data.data.warnings.includes("possible_duplicate"));
    assert.ok(approved.data.reviewed_at);
  }

  for (const override of [{ totalAmount: 900 }, { supplierVatNumber: null }, { paymentMethod: "unknown" }, { currency: null }]) {
    assert.equal((await request(server, { data: { ...data, ...override }, confirmLowConfidence: true }, token())).status, 400);
  }
  assert.equal((await request(server, { data, confirmLowConfidence: "true" }, token())).status, 400);
  assert.equal((await request(server, { data: { ...data, confirmLowConfidence: true } }, token())).status, 400);
  assert.equal(updates, 3);

  activeRole = "viewer";
  assert.equal((await request(server, { data, confirmLowConfidence: true }, token())).status, 403);
  activeRole = "owner";
  activeCompany = foreignCompanyId;
  assert.equal((await request(server, { data, confirmLowConfidence: true, companyId }, token())).status, 404);
  assert.equal(updates, 3);
  activeCompany = companyId;
  assert.equal((await request(server, { data: { ...data, confidence: 0.95 } }, token())).status, 200);
});
