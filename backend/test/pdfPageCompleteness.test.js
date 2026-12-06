const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const PDFDocument = require("pdfkit");
const { config } = require("../src/config/env");
const { convertPdfToImages, preparePdfForOcr } = require("../src/services/pdfConversionService");

async function createPdf(filePath, pageCount) {
  const buffer = await new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ autoFirstPage: false });
    const chunks = [];
    pdf.on("data", (chunk) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
    for (let index = 0; index < pageCount; index += 1) {
      pdf.addPage().text(index === pageCount - 1 ? "Final page: invoice total" : `Invoice items, page ${index + 1}`);
    }
    pdf.end();
  });
  await fs.writeFile(filePath, buffer);
}

async function withPdf(pageCount, limit, work) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "ocr-complete-pdf-"));
  const original = { outputDir: config.outputDir, pdfRenderDpi: config.pdfRenderDpi, pdfMaxPages: config.pdfMaxPages };
  try {
    config.outputDir = path.join(tempDir, "outputs");
    config.pdfRenderDpi = 72;
    config.pdfMaxPages = limit;
    const filePath = path.join(tempDir, "invoice.pdf");
    await createPdf(filePath, pageCount);
    return await work(filePath);
  } finally {
    Object.assign(config, original);
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

test("PDF conversion includes the final totals page for invoices longer than five pages", async () => {
  await withPdf(6, 20, async (filePath) => {
    const images = await convertPdfToImages(filePath);
    assert.equal(images.length, 6);
    assert.match(images[5], /invoice-page-006\.png$/);
    assert.ok((await fs.stat(images[5])).size > 0);
  });
});

test("over-limit PDFs are rejected before rendering rather than silently truncated", async () => {
  await withPdf(6, 5, async (filePath) => {
    await assert.rejects(() => convertPdfToImages(filePath), (error) => error.statusCode === 400 && error.code === "pdf_page_limit_exceeded");
    await assert.rejects(() => fs.stat(path.join(config.outputDir, "pdf-pages", "invoice")), { code: "ENOENT" });
  });
});

test("PDF conversion still allows documents exactly at the configured limit", async () => {
  await withPdf(2, 2, async (filePath) => {
    const prepared = await preparePdfForOcr(filePath);
    assert.equal(prepared.imagePaths.length, 2);
    assert.equal(prepared.pageTexts.length, 2);
    assert.match(prepared.pageTexts[1], /Final page: invoice total/);
  });
});
