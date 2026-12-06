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
const otherCompanyId = "507f1f77bcf86cd799439012";
const userId = "507f1f77bcf86cd799439013";
const membershipId = "507f1f77bcf86cd799439014";

function request(server, query, token) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, path: `/api/documents?${query}`,
      headers: { Connection: "close", ...(token ? { Authorization: `Bearer ${token}` } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("the document API keeps all three categories separate under authenticated company scope", async (t) => {
  const restore = [];
  function stub(model, method, implementation) {
    const original = model[method];
    restore.push(() => { model[method] = original; });
    model[method] = implementation;
  }
  const groups = {
    expense: ["invoice", "receipt", null, "other"],
    automotive: ["service_protocol", "handover_protocol", "warranty_card"],
    construction: ["construction_estimate", "construction_act", "construction_offer", "construction_protocol"]
  };
  const rows = Object.values(groups).flat().map((documentType, index) => ({
    _id: `document-${index}`, companyId, documentType, status: "uploaded", data: { documentType, issueDate: "2026-08-13" }
  }));
  rows.push({ _id: "foreign-act", companyId: otherCompanyId, documentType: "construction_act", status: "uploaded", data: {} });
  stub(User, "findById", async () => ({ _id: userId, email: "test@example.com", isActive: true }));
  stub(Company, "findById", async () => ({ _id: companyId, name: "Company" }));
  stub(Membership, "findById", async () => ({ _id: membershipId, userId, companyId, role: "owner", isActive: true }));
  function matching(query) {
    assert.equal(query.companyId, companyId);
    return rows.filter((row) => row.companyId === query.companyId
      && (query.documentType?.$in ? query.documentType.$in.includes(row.documentType) : row.documentType === query.documentType));
  }
  stub(Document, "find", (query) => {
    let skipped = 0;
    return { sort() { return this; }, skip(value) { skipped = value; return this; }, limit(value) { return matching(query).slice(skipped, skipped + value); } };
  });
  stub(Document, "countDocuments", async (query) => matching(query).length);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => { restore.reverse().forEach((fn) => fn()); await new Promise((resolve) => server.close(resolve)); });
  const token = signToken({ sub: userId, company_id: companyId, membership_id: membershipId });
  assert.equal((await request(server, "documentGroup=construction")).status, 401);
  for (const [group, types] of Object.entries(groups)) {
    const result = await request(server, `documentGroup=${group}&companyId=${otherCompanyId}`, token);
    assert.equal(result.status, 200);
    assert.equal(result.data.documentGroup, group);
    assert.equal(result.data.pagination.total, types.length);
    assert.deepEqual(result.data.documents.map((row) => row.documentType), types);
    assert.ok(result.data.documents.every((row) => row.id !== "foreign-act"));
  }
  assert.equal((await request(server, "documentGroup=construction&documentType=invoice", token)).status, 400);
  assert.equal((await request(server, "documentGroup=invalid", token)).status, 400);
});
