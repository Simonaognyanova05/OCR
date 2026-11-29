const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const app = require("../src/app");
const User = require("../src/models/User");
const Company = require("../src/models/Company");
const Membership = require("../src/models/Membership");
const Document = require("../src/models/Document");
const Contract = require("../src/models/Contract");
const Decision = require("../src/models/ExpenseControlDecision");
const { signToken } = require("../src/utils/auth");
const repository = require("../src/services/expenseControlRepository");

const companyA = "507f1f77bcf86cd799439011";
const companyB = "507f1f77bcf86cd799439012";
const userId = "507f1f77bcf86cd799439013";
const memberA = "507f1f77bcf86cd799439014";
const memberB = "507f1f77bcf86cd799439015";

function request(server, path, token, body, method = "GET") {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers["Content-Type"] = "application/json";
    const req = http.request({ port: server.address().port, path, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const buffer = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, buffer,
          body: res.headers["content-type"]?.includes("application/json") ? JSON.parse(buffer.toString()) : null });
      });
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

function invoice(id, companyId, date, price) {
  return { _id: id, companyId, status: "approved", storedFile: "private.pdf", data: {
    documentType: "invoice", documentNumber: id, issueDate: date, supplierName: "Supplier", supplierVatNumber: "BG123456789",
    currency: "EUR", netAmount: price * 10, totalAmount: price * 12, personalName: "Private Person", egn: "private",
    items: [{ name: "Service", quantity: 10, unit: "month", unitPrice: price, totalPrice: price * 10, priceBasis: "net", vatRate: 20 }]
  } };
}

test("expense control API enforces live roles, tenant scoping and evidence-backed decisions", async (t) => {
  const original = [];
  const stub = (object, key, value) => { const old = object[key]; original.push(() => { object[key] = old; }); object[key] = value; };
  let role = "owner";
  let queries = 0;
  let availabilityQueries = 0;
  let overflow = false;
  const decisions = new Map();
  const documents = [invoice("old-a", companyA, "2026-10-10", 10), invoice("new-a", companyA, "2026-11-10", 12),
    invoice("old-b", companyB, "2026-10-10", 50), invoice("new-b", companyB, "2026-11-10", 50)];
  stub(User, "findById", async () => ({ _id: userId, name: "Owner", email: "owner@example.com", isActive: true }));
  stub(Company, "findById", async (id) => ({ _id: id, name: "Client", documentLimit: 1000 }));
  stub(Membership, "findById", async (id) => ({ _id: id, userId, companyId: id === memberA ? companyA : companyB, role, isActive: true }));
  stub(Document, "find", (query) => {
    queries += 1;
    assert.ok([companyA, companyB].includes(query.companyId));
    assert.deepEqual(query.status, { $in: ["approved", "exported"] });
    assert.deepEqual(query["data.issueDate"], { $gte: "2025-11-01", $lte: "2026-11-30" });
    const chain = { select(selection) { assert.ok(!/personalName|egn|storedFile/.test(selection)); return chain; }, sort() { return chain; }, limit(limit) { assert.equal(limit, 10001); return chain; },
      async lean() { return overflow ? Array(10001).fill(documents[0]) : documents.filter((document) => document.companyId === query.companyId && query.status.$in.includes(document.status)); } };
    return chain;
  });
  stub(Document, "aggregate", async (pipeline) => {
    availabilityQueries += 1;
    const tenantId = pipeline[0].$match.companyId.toString();
    assert.ok([companyA, companyB].includes(tenantId));
    const groups = new Map();
    for (const document of documents.filter((entry) => entry.companyId === tenantId)) {
      const month = document.data?.issueDate?.slice(0, 7) || null;
      const key = `${month}:${document.status}`;
      if (!groups.has(key)) groups.set(key, { _id: { month, status: document.status }, count: 0 });
      groups.get(key).count += 1;
    }
    return [...groups.values()];
  });
  stub(Contract, "find", (query) => {
    assert.ok([companyA, companyB].includes(query.companyId));
    assert.equal(query.status, "extracted");
    const chain = { select() { return chain; }, sort() { return chain; }, limit() { return chain; }, async lean() { return []; } };
    return chain;
  });
  stub(Decision, "find", (query) => {
    assert.ok([companyA, companyB].includes(query.companyId));
    const chain = { select() { return chain; }, async lean() {
      return [...decisions.values()].filter((decision) => decision.companyId === query.companyId && decision.month === query.month && query.fingerprint.$in.includes(decision.fingerprint));
    } };
    return chain;
  });
  stub(Decision, "findOneAndUpdate", async (query, update, options) => {
    assert.equal(options.runValidators, true);
    const decision = { ...query, ...update.$set };
    assert.equal(decision.decidedBy, userId);
    decisions.set(`${query.companyId}:${query.month}:${query.fingerprint}`, decision);
    return decision;
  });
  const tokenA = signToken({ sub: userId, company_id: companyA, membership_id: memberA, role: "owner" });
  const tokenB = signToken({ sub: userId, company_id: companyB, membership_id: memberB, role: "owner" });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => { original.reverse().forEach((restore) => restore()); await new Promise((resolve) => server.close(resolve)); });
  const root = "/api/expense-control";
  let fingerprint;

  await t.test("anonymous access is denied for overview, prices, decisions and reports", async () => {
    for (const suffix of ["?month=2026-11", "/prices?month=2026-11", "/report/pdf?month=2026-11"]) {
      assert.equal((await request(server, `${root}${suffix}`)).status, 401);
    }
    assert.equal((await request(server, `${root}/decisions/${"a".repeat(64)}`, null, { month: "2026-11", status: "confirmed" }, "PUT")).status, 401);
    assert.equal(queries, 0);
    assert.equal(availabilityQueries, 0);
  });
  await t.test("owner can analyze own company, ignoring supplied company identifiers", async () => {
    const response = await request(server, `${root}?month=2026-11&companyId=${companyB}&limit=10000`, tokenA);
    assert.equal(response.status, 200);
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.equal(response.body.coverage.checkedDocuments, 1);
    assert.equal(response.body.alerts.length, 1);
    assert.equal(response.body.pagination.limit, 100);
    assert.equal(response.body.alerts[0].estimatedAmount, 20);
    assert.equal(response.body.availability.totals.totalDocuments, 2);
    assert.equal(response.body.availability.selectedMonth.totalDocuments, 1);
    fingerprint = response.body.alerts[0].fingerprint;
    assert.doesNotMatch(JSON.stringify(response.body), /new-b|old-b|Private Person|private\.pdf|"egn"/);
  });
  await t.test("price history is paginated and source data stays company-scoped", async () => {
    const response = await request(server, `${root}/prices?month=2026-11&supplier=Supplier&item=Service&limit=1`, tokenA);
    assert.equal(response.status, 200);
    assert.equal(response.body.pagination.total, 2);
    assert.equal(response.body.prices.length, 1);
    assert.equal(response.body.prices[0].documentId, "new-a");
  });
  await t.test("foreign company cannot read or decide another company's finding", async () => {
    const response = await request(server, `${root}?month=2026-11&companyId=${companyA}`, tokenB);
    assert.equal(response.status, 200);
    assert.equal(response.body.alerts.length, 0);
    assert.doesNotMatch(JSON.stringify(response.body), /new-a|old-a/);
    const update = await request(server, `${root}/decisions/${fingerprint}`, tokenB, { month: "2026-11", status: "confirmed", companyId: companyA, userId }, "PUT");
    assert.equal(update.status, 404);
    assert.equal(decisions.size, 0);
  });
  await t.test("decisions survive repeated analysis and use authenticated company/user", async () => {
    const update = await request(server, `${root}/decisions/${fingerprint}`, tokenA,
      { month: "2026-11", status: "confirmed", note: "Проверено с доставчика", companyId: companyB, userId: "other-user" }, "PUT");
    assert.equal(update.status, 200);
    assert.equal(decisions.size, 1);
    assert.equal([...decisions.values()][0].companyId, companyA);
    for (let i = 0; i < 2; i += 1) {
      const result = (await request(server, `${root}?month=2026-11`, tokenA)).body;
      assert.equal(result.summary.confirmed, 1);
      assert.equal(result.alerts[0].note, "Проверено с доставчика");
    }
    const dismissed = await request(server, `${root}/decisions/${fingerprint}`, tokenA, { month: "2026-11", status: "dismissed" }, "PUT");
    assert.equal(dismissed.status, 200);
    const result = (await request(server, `${root}?month=2026-11&status=dismissed`, tokenA)).body;
    assert.deepEqual(result.summary.estimatedExposure, []);
    assert.equal(result.pagination.total, 1);
  });
  await t.test("reports are protected PDF downloads and do not export source invoices", async () => {
    const response = await request(server, `${root}/report/pdf?month=2026-11`, tokenA);
    assert.equal(response.status, 200);
    assert.match(response.headers["content-type"], /application\/pdf/);
    assert.match(response.headers["content-disposition"], /expense-control-2026-11\.pdf/);
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.equal(response.buffer.subarray(0, 5).toString(), "%PDF-");
    assert.ok(documents.every((document) => document.status === "approved"));
  });
  await t.test("employee role from live membership denies access despite owner token claim", async () => {
    role = "employee";
    const before = queries;
    const availabilityBefore = availabilityQueries;
    for (const suffix of ["?month=2026-11", "/prices?month=2026-11", "/report/pdf?month=2026-11"]) {
      assert.equal((await request(server, `${root}${suffix}`, tokenA)).status, 403);
    }
    assert.equal((await request(server, `${root}/decisions/${fingerprint}`, tokenA, { month: "2026-11", status: "open" }, "PUT")).status, 403);
    assert.equal(queries, before);
    assert.equal(availabilityQueries, availabilityBefore);
    role = "accountant";
    assert.equal((await request(server, `${root}?month=2026-11`, tokenA)).status, 200);
    role = "owner";
  });
  await t.test("changed evidence requires a fresh decision and old fingerprints cannot be updated", async () => {
    const current = documents[1];
    current.data.items[0].unitPrice = 16;
    current.data.items[0].totalPrice = 160;
    current.data.netAmount = 160;
    current.data.totalAmount = 192;
    const result = (await request(server, `${root}?month=2026-11`, tokenA)).body;
    assert.equal(result.alerts[0].status, "open");
    assert.notEqual(result.alerts[0].fingerprint, fingerprint);
    assert.equal((await request(server, `${root}/decisions/${fingerprint}`, tokenA, { month: "2026-11", status: "confirmed" }, "PUT")).status, 404);
  });
  await t.test("invalid periods, filters, identifiers and notes return safe 400 responses", async () => {
    for (const suffix of ["?month=2026-13", "?month=2026-11&page=-1", "?month=2026-11&status=paid", "?month=2026-11&type=unknown", "?month[]=2026-11", "/prices?month=2026-11&item=" + "a".repeat(81)]) {
      assert.equal((await request(server, `${root}${suffix}`, tokenA)).status, 400);
    }
    for (const body of [{ month: "2026-11", status: "paid" }, { month: "2026-11", status: "open", note: {} }, { month: "2026-11", status: "open", note: "a".repeat(1001) }]) {
      assert.equal((await request(server, `${root}/decisions/${fingerprint}`, tokenA, body, "PUT")).status, 400);
    }
    assert.equal((await request(server, `${root}/decisions/invalid`, tokenA, { month: "2026-11", status: "open" }, "PUT")).status, 400);
  });
  await t.test("oversized histories fail explicitly rather than reporting incomplete financial totals", async () => {
    overflow = true;
    assert.equal((await request(server, `${root}?month=2026-11`, tokenA)).status, 422);
    overflow = false;
  });
  await t.test("an August document awaiting approval explains November zeros without entering financial totals", async () => {
    const current = documents.find((document) => document._id === "new-a");
    const previousStatus = current.status;
    const previousDate = current.data.issueDate;
    try {
      current.status = "needs_review";
      current.data.issueDate = "2026-08-13";
      const response = await request(server, `${root}?month=2026-11`, tokenA);
      assert.equal(response.status, 200);
      assert.equal(response.body.coverage.checkedDocuments, 0);
      assert.equal(response.body.availability.totals.needsReviewDocuments, 1);
      assert.equal(response.body.availability.months.find((entry) => entry.month === "2026-08").needsReviewDocuments, 1);
      assert.equal(response.body.availability.suggestedMonth, "2026-10");
      assert.deepEqual(response.body.summary.estimatedExposure, []);
    } finally {
      current.status = previousStatus;
      current.data.issueDate = previousDate;
    }
  });
});

test("expense control repositories reject unscoped access and decisions have a tenant-aware unique index", async () => {
  await assert.rejects(() => repository.loadExpenseControlSources(null, {}), /companyId is required/);
  await assert.rejects(() => repository.listExpenseControlDecisions(null, "2026-11", []), /companyId is required/);
  await assert.rejects(() => repository.saveExpenseControlDecision(null, userId, {}), /companyId is required/);
  await assert.rejects(() => repository.getExpenseControlAvailability(null), /companyId is required/);
  assert.ok(Decision.schema.indexes().some(([fields, options]) => fields.companyId === 1 && fields.month === 1 && fields.fingerprint === 1 && options.unique));
});
