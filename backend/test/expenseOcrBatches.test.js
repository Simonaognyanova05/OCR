const test = require("node:test");
const assert = require("node:assert/strict");
const { mergeExpenseExtractions } = require("../src/utils/mergeExpenseExtractions");

function part(values = {}) {
  return { documentType: "invoice", documentNumber: null, issueDate: null, supplierName: null,
    currency: null, totalAmount: null, netAmount: null, vatAmount: null, paymentMethod: "unknown", confidence: 0.9, items: [], ...values };
}

test("page-group merging preserves every row including identical legitimate rows and first-page identity", () => {
  const item = { name: "Item", quantity: 2, unitPrice: 10, totalPrice: 20 };
  const result = mergeExpenseExtractions([
    part({ documentNumber: "INV-1", issueDate: "2026-08-13", supplierName: "Supplier", items: [item] }),
    part({ items: [item] }),
    part({ totalAmount: 45, netAmount: 45, vatAmount: 0, currency: "EUR", paymentMethod: "bank_transfer", items: [{ name: "Insurance", totalPrice: 5 }] })
  ]);
  assert.equal(result.items.length, 3);
  assert.deepEqual(result.items.slice(0, 2), [item, item]);
  assert.equal(result.documentNumber, "INV-1");
  assert.equal(result.issueDate, "2026-08-13");
  assert.equal(result.supplierName, "Supplier");
  assert.equal(result.totalAmount, 45);
  assert.equal(result.vatAmount, 0);
  assert.equal(result.paymentMethod, "bank_transfer");
});

test("page-group merging does not combine partial amounts, invent VAT or hide currency conflicts", () => {
  const result = mergeExpenseExtractions([
    part({ totalAmount: 100, netAmount: 100, vatAmount: 0, currency: "EUR", confidence: 0.95 }),
    part({ totalAmount: 120, netAmount: 100, currency: "USD", confidence: 0.72 })
  ]);
  assert.equal(result.totalAmount, 120);
  assert.equal(result.netAmount, 100);
  assert.equal(result.vatAmount, null);
  assert.equal(result.currency, null);
  assert.equal(result.confidence, 0.72);
  assert.equal(mergeExpenseExtractions([part({ netAmount: 100 })]).totalAmount, null);
});

test("a dedicated first/last-page summary supplies document totals without duplicating its item rows", () => {
  const result = mergeExpenseExtractions([
    part({ documentNumber: "wrong-fragment-number", totalAmount: 20, netAmount: 20, items: [{ name: "A" }] }),
    part({ totalAmount: null, items: [{ name: "B" }] })
  ], part({ documentNumber: "INV-1", totalAmount: 120, netAmount: 100, vatAmount: 20, items: [{ name: "Must not duplicate" }] }));
  assert.equal(result.documentNumber, "INV-1");
  assert.equal(result.totalAmount, 120);
  assert.deepEqual(result.items.map((item) => item.name), ["A", "B"]);
});

test("long invoice extraction uses non-overlapping sequential image batches and merges all responses", async () => {
  const openAiPath = require.resolve("openai");
  const originalOpenAi = require(openAiPath);
  const fileUtils = require("../src/utils/fileUtils");
  const originalImageToDataUrl = fileUtils.imageToDataUrl;
  const { config } = require("../src/config/env");
  const originalKey = config.apiKey;
  const servicePath = require.resolve("../src/services/ocrService");
  const originalServiceCache = require.cache[servicePath];
  const calls = [];
  const textCalls = [];
  let active = 0;
  class FakeOpenAI {
    constructor() {
      this.responses = { create: async (payload) => {
        active += 1;
        assert.equal(active, 1);
        const images = payload.input[1].content.filter((input) => input.type === "input_image").map((input) => input.image_url);
        calls.push(images);
        textCalls.push(payload.input[1].content.filter((input) => input.type === "input_text").slice(1).map((input) => input.text));
        await new Promise((resolve) => setImmediate(resolve));
        active -= 1;
        const isSummary = calls.length === 1;
        const result = part({ currency: "USD", items: isSummary ? [] : images.map((image) => ({ name: image })),
          ...(isSummary ? { totalAmount: 100, netAmount: 100, vatAmount: 0 } : {}) });
        return { output_text: JSON.stringify(result) };
      } };
    }
  }
  try {
    require.cache[openAiPath].exports = FakeOpenAI;
    fileUtils.imageToDataUrl = async (imagePath) => imagePath;
    config.apiKey = "test-only-placeholder";
    delete require.cache[servicePath];
    const service = require(servicePath);
    const pages = Array.from({ length: 11 }, (_, index) => `page-${index + 1}`);
    const result = await service.extractExpenseDocumentFromImages(pages, { pageTexts: pages.map((page) => `Native text ${page}, $10`) });
    assert.deepEqual(calls.map((images) => images.length), [2, 5, 5, 1]);
    assert.deepEqual(calls[0], [pages[0], pages[10]]);
    assert.deepEqual(calls.slice(1).flat(), pages);
    assert.deepEqual(result.items.map((item) => item.name), pages);
    assert.equal(result.totalAmount, 100);
    assert.equal(result.currency, null);
    assert.deepEqual(textCalls.map((texts) => texts.length), [2, 5, 5, 1]);
    assert.ok(textCalls[2][0].includes("Native text page-6"));
    assert.ok(textCalls[3][0].includes("Native text page-11"));
    const explicitCurrency = await service.extractExpenseDocumentFromImages(["single-page"], { pageTexts: ["TOTAL USD $10"] });
    assert.equal(explicitCurrency.currency, "USD");
  } finally {
    require.cache[openAiPath].exports = originalOpenAi;
    fileUtils.imageToDataUrl = originalImageToDataUrl;
    config.apiKey = originalKey;
    if (originalServiceCache) require.cache[servicePath] = originalServiceCache;
    else delete require.cache[servicePath];
  }
});
