const PDFDocument = require("pdfkit");
const { registerPdfFonts } = require("./exportService");
const { getExpenseControlAnalysis } = require("./expenseControlService");

const colors = {
  forest: "#163D33", green: "#24745C", mint: "#EEF6F1", ink: "#20372E",
  muted: "#687B72", border: "#DEE8E1", light: "#F7F9F6", white: "#FFFFFF",
  amber: "#AA7226", amberLight: "#FCF4E7", gray: "#87958E"
};
const statuses = {
  open: { label: "За проверка", color: colors.amber, background: colors.amberLight },
  confirmed: { label: "Потвърдено", color: colors.green, background: colors.mint },
  dismissed: { label: "Отхвърлено", color: colors.muted, background: colors.light }
};
const typeLabels = {
  duplicate: "ВЪЗМОЖЕН ДУБЛИКАТ", price_increase: "УВЕЛИЧЕНИЕ НА ЦЕНА",
  billing_frequency: "ЧЕСТОТА НА ФАКТУРИРАНЕ", expired_contract: "СРОК НА ДОГОВОР"
};
const priceBasisLabels = { net: "без ДДС", gross: "с ДДС", unknown: "неизвестна база" };

function number(value, maxDecimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("bg-BG", { minimumFractionDigits: maxDecimals === 2 ? 2 : 0, maximumFractionDigits: maxDecimals }).format(value);
}

function money(amount, currency) {
  return amount === null || amount === undefined ? "Неоценен ефект" : `${number(amount)} ${currency}`;
}

function date(value) {
  const source = value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : String(value || "");
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(source);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : "—";
}

function dateTime(value) {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return "—";
  const time = new Intl.DateTimeFormat("bg-BG", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(parsed);
  return `${date(parsed)}, ${time} UTC`;
}

function monthLabel(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("bg-BG", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

// Explicit text measurement and pagination keep long source rows/notes intact,
// while reserving the same header and footer space on every page.
function createLayout(pdf, fonts, analysis) {
  const margin = 42;
  const width = 595.28 - margin * 2;
  const bottom = 765;
  let cursor = 0;
  let section = "МЕСЕЧЕН ФИНАНСОВ ОТЧЕТ";

  function style(options = {}) {
    return { size: 10, color: colors.ink, bold: false, ...options };
  }

  function wrap(value, availableWidth, options = {}) {
    const settings = style(options);
    pdf.font(settings.bold ? fonts.bold : fonts.regular).fontSize(settings.size);
    const lines = [];
    for (const paragraph of String(value ?? "—").split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.split(/\s+/u).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (pdf.widthOfString(candidate) <= availableWidth) { line = candidate; continue; }
        if (line) { lines.push(line); line = ""; }
        for (const character of word) {
          if (line && pdf.widthOfString(line + character) > availableWidth) { lines.push(line); line = ""; }
          line += character;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  function drawLines(lines, x, y, availableWidth, options = {}) {
    const settings = style(options);
    const lineHeight = settings.size * 1.4;
    pdf.font(settings.bold ? fonts.bold : fonts.regular).fontSize(settings.size).fillColor(settings.color);
    lines.forEach((line, index) => {
      pdf.text(line, x, y + index * lineHeight, { width: availableWidth, height: lineHeight + 1, lineBreak: false, align: settings.align || "left" });
    });
    return lines.length * lineHeight;
  }

  function text(value, x, y, availableWidth, options = {}) {
    return drawLines(wrap(value, availableWidth, options), x, y, availableWidth, options);
  }

  function line(y, color = colors.border) {
    pdf.moveTo(margin, y).lineTo(margin + width, y).lineWidth(0.6).strokeColor(color).stroke();
  }

  function box(x, y, boxWidth, height, background = colors.light, border = colors.border) {
    pdf.roundedRect(x, y, boxWidth, height, 9).lineWidth(0.6).fillAndStroke(background, border);
  }

  function addPage(label = section) {
    section = label;
    pdf.addPage();
    text("Centche", margin, 29, 200, { size: 20, bold: true, color: colors.forest });
    text(analysis.month, margin + width - 100, 34, 100, { size: 10, color: colors.muted, align: "right" });
    text(label, margin, 64, width, { size: 8, bold: true, color: colors.muted });
    line(85);
    cursor = 105;
  }

  function ensure(height) {
    if (cursor + height > bottom) addPage();
  }

  function paragraph(value, options = {}) {
    const settings = style(options);
    const padding = options.padding || 0;
    const lines = wrap(value, width - padding * 2, settings);
    const lineHeight = settings.size * 1.4;
    let offset = 0;
    while (offset < lines.length) {
      ensure(lineHeight + padding * 2);
      const count = Math.min(lines.length - offset, Math.floor((bottom - cursor - padding * 2) / lineHeight));
      const height = count * lineHeight + padding * 2;
      if (options.background) box(margin, cursor, width, height, options.background);
      drawLines(lines.slice(offset, offset + count), margin + padding, cursor + padding, width - padding * 2, settings);
      cursor += height;
      offset += count;
    }
    cursor += options.gap ?? 12;
  }

  function heading(title, subtitle) {
    ensure(75);
    paragraph(title, { size: 18, bold: true, color: colors.forest, gap: 6 });
    if (subtitle) paragraph(subtitle, { size: 9, color: colors.muted, gap: 20 });
  }

  function table(columns, rows, continuationLabel, options = {}) {
    const padding = 9;
    const fontSize = options.size || 8.5;
    const cellStyle = { size: fontSize, bold: options.bold || false };
    const lineHeight = fontSize * 1.4;
    const headerLines = columns.map((column) => wrap(column.label, column.width - padding * 2, { size: 8, bold: true }));
    const headerHeight = Math.max(...headerLines.map((lines) => lines.length)) * 11.2 + 18;
    function header() {
      pdf.rect(margin, cursor, width, headerHeight).fill(colors.mint);
      let x = margin;
      columns.forEach((column, index) => {
        drawLines(headerLines[index], x + padding, cursor + 9, column.width - padding * 2, { size: 8, bold: true, color: colors.forest });
        x += column.width;
      });
      cursor += headerHeight;
    }
    if (cursor + headerHeight + 45 > bottom) {
      addPage();
      paragraph(continuationLabel, { size: 9, bold: true, color: colors.muted, gap: 10 });
    }
    header();
    rows.forEach((cells, rowIndex) => {
      const cellLines = cells.map((cell, index) => wrap(cell, columns[index].width - padding * 2, cellStyle));
      const rowLines = Math.max(...cellLines.map((lines) => lines.length));
      let offset = 0;
      while (offset < rowLines) {
        if (cursor + Math.min(2, rowLines - offset) * lineHeight + padding * 2 > bottom) {
          addPage();
          paragraph(continuationLabel, { size: 9, bold: true, color: colors.muted, gap: 10 });
          header();
        }
        const count = Math.min(rowLines - offset, Math.floor((bottom - cursor - padding * 2) / lineHeight));
        const height = count * lineHeight + padding * 2;
        if (rowIndex % 2 === 0) pdf.rect(margin, cursor, width, height).fill(colors.light);
        let x = margin;
        cellLines.forEach((lines, index) => {
          drawLines(lines.slice(offset, offset + count), x + padding, cursor + padding, columns[index].width - padding * 2, cellStyle);
          x += columns[index].width;
        });
        cursor += height;
        line(cursor);
        offset += count;
      }
    });
    cursor += 16;
  }

  return { margin, width, bottom, wrap, text, box, line, addPage, ensure, paragraph, heading, table,
    setSection(label) { section = label; },
    get y() { return cursor; }, set y(value) { cursor = value; } };
}

function renderOverview(pdf, layout, analysis, companyName) {
  const { margin, width } = layout;
  pdf.addPage();
  pdf.rect(0, 0, pdf.page.width, 193).fill(colors.forest);
  pdf.save().rect(0, 0, pdf.page.width, 193).clip();
  pdf.circle(pdf.page.width - 28, 168, 110).lineWidth(1).strokeColor("#31594A").stroke();
  pdf.circle(pdf.page.width - 28, 168, 80).stroke();
  pdf.restore();
  layout.text("Centche", margin, 30, 240, { size: 23, bold: true, color: colors.white });
  layout.text(analysis.month, margin + width - 100, 37, 100, { size: 10, color: "#C2D8CA", align: "right" });
  layout.text("МЕСЕЧЕН ФИНАНСОВ ОТЧЕТ", margin, 77, width, { size: 8.5, bold: true, color: "#BED9CB" });
  layout.text("Контрол на разходите", margin, 100, width, { size: 29, bold: true, color: colors.white });
  layout.text(`${date(analysis.dateFrom)} – ${date(analysis.dateTo)}  /  по дата на документа`, margin, 154, width, { size: 9, color: "#D3E3D9" });
  layout.y = 216;
  layout.paragraph(companyName, { size: 15, bold: true, color: colors.forest, gap: 4 });
  layout.paragraph(`${monthLabel(analysis.month)}  ·  Изготвен на ${dateTime(analysis.generatedAt)}`, { size: 9, color: colors.muted, gap: 22 });

  const cards = [
    ["Проверени документи", analysis.coverage.checkedDocuments, `С историята: ${analysis.coverage.historyDocuments}`],
    ["Открити отклонения", analysis.summary.total, `За проверка: ${analysis.summary.open}`],
    ["Потвърдени отклонения", analysis.summary.confirmed, `Отхвърлени: ${analysis.summary.dismissed}`]
  ];
  layout.ensure(114);
  const cardWidth = (width - 24) / 3;
  cards.forEach(([label, value, caption], index) => {
    const x = margin + index * (cardWidth + 12);
    layout.box(x, layout.y, cardWidth, 104);
    layout.text(label, x + 14, layout.y + 13, cardWidth - 28, { size: 8.5, color: colors.muted });
    layout.text(String(value), x + 14, layout.y + 35, cardWidth - 28, { size: 29, bold: true, color: colors.forest });
    layout.text(caption, x + 14, layout.y + 79, cardWidth - 28, { size: 8, color: colors.muted });
  });
  layout.y += 128;

  layout.heading("Прогнозен финансов ефект", "Суми без ДДС. Всяка валута е показана отделно.");
  const estimated = new Map(analysis.summary.estimatedExposure.map((value) => [value.currency, value.amount]));
  const confirmed = new Map(analysis.summary.confirmedExposure.map((value) => [value.currency, value.amount]));
  const currencies = [...new Set([...estimated.keys(), ...confirmed.keys()])].sort();
  if (currencies.length) {
    layout.table([
      { label: "Валута", width: 78 }, { label: "Общо (без отхвърлените)", width: (width - 78) / 2 },
      { label: "От потвърдени сигнали", width: (width - 78) / 2 }
    ], currencies.map((currency) => [currency, number(estimated.get(currency)), number(confirmed.get(currency))]), "Финансов ефект · продължение", { size: 14, bold: true });
  } else {
    layout.paragraph("Няма оценена сума по наличните сигнали.", { padding: 16, background: colors.mint, color: colors.forest });
  }
  layout.paragraph(`Неоценени сигнали: ${analysis.summary.unquantified}. Тире в таблицата означава липса на оценена сума.`, { size: 8, color: colors.muted, gap: 22 });

  layout.ensure(85);
  layout.paragraph("Състояние на сигналите", { size: 11, bold: true, gap: 12 });
  pdf.roundedRect(margin, layout.y, width, 6, 3).fill(colors.border);
  let x = margin;
  const segments = [["open", analysis.summary.open], ["confirmed", analysis.summary.confirmed], ["dismissed", analysis.summary.dismissed]];
  segments.forEach(([status, count]) => {
    const segmentWidth = analysis.summary.total ? width * count / analysis.summary.total : 0;
    if (segmentWidth) pdf.rect(x, layout.y, segmentWidth, 6).fill(statuses[status].color);
    x += segmentWidth;
  });
  layout.y += 19;
  segments.forEach(([status, count], index) => {
    const left = margin + index * width / 3;
    pdf.circle(left + 3, layout.y + 5, 3).fill(statuses[status].color);
    layout.text(`${statuses[status].label}: ${count}`, left + 13, layout.y, width / 3 - 16, { size: 8.5, color: colors.muted });
  });
  layout.y += 35;
  layout.paragraph(`Ценова история: ${analysis.coverage.comparableItemRows} от ${analysis.coverage.itemRows} реда с достатъчни данни за сравнение. История от ${date(analysis.historyFrom)}.`,
    { size: 9, padding: 14, background: colors.mint, color: colors.forest });
  if (!analysis.alerts.length) {
    layout.paragraph("Не са открити отклонения по наличните данни и текущите правила.", { size: 11, bold: true, color: colors.green });
  }
}

function renderEvidence(layout, alert) {
  const groups = new Map();
  alert.evidence.forEach((point) => {
    const key = `${point.sourceType}:${point.documentId || point.contractId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(point);
  });
  let sourceNumber = 0;
  for (const points of groups.values()) {
    sourceNumber += 1;
    const point = points[0];
    const items = points.filter((value) => value.itemIndex !== undefined);
    layout.ensure(items.length ? 230 : 110);
    const isContract = point.sourceType === "contract";
    const label = isContract ? "ДОГОВОР" : point.documentId === alert.documentId ? "ТЕКУЩ ДОКУМЕНТ" : "СРАВНИТЕЛЕН ДОКУМЕНТ";
    layout.paragraph(`ИЗТОЧНИК ${String(sourceNumber).padStart(2, "0")}  /  ${label}`, { size: 8, bold: true, color: colors.green, gap: 6 });
    layout.paragraph(isContract ? point.title : `${point.documentType === "receipt" ? "Касова бележка" : "Фактура"} № ${point.documentNumber || "Без номер"}`,
      { size: 11, bold: true, gap: 5 });
    if (isContract) {
      layout.paragraph(`${point.partyA} / ${point.partyB}`, { size: 9, color: colors.muted, gap: 8 });
      layout.paragraph(`${date(point.startDate)} – ${date(point.endDate)}  ·  Без автоматично подновяване  ·  ${point.currency}`, { size: 9, gap: 6 });
    } else {
      layout.paragraph(`${point.supplierName || "Без доставчик"}${point.supplierVatNumber ? `  ·  ${point.supplierVatNumber}` : ""}`, { size: 9, color: colors.muted, gap: 8 });
      layout.paragraph(`Дата: ${date(point.issueDate)}  ·  Без ДДС: ${money(point.netAmount, point.currency)}${point.totalAmount == null ? "" : `  ·  Общо: ${money(point.totalAmount, point.currency)}`}`, { size: 9, gap: 6 });
    }
    layout.paragraph(`ID: ${point.contractId || point.documentId}`, { size: 7.5, color: colors.muted, gap: 12 });
    if (items.length) {
      layout.table([
        { label: "Ред", width: 42 }, { label: "Артикул / услуга", width: 150 }, { label: "Количество", width: 80 },
        { label: "Единична цена / стойност на реда", width: 119 }, { label: "Ед. цена без ДДС", width: layout.width - 391 }
      ], items.map((item) => [
        String(item.itemIndex + 1), item.itemName || "Нечетим ред", `${number(item.quantity, 6)} ${item.unit || "неизвестна единица"}`,
        `${number(item.unitPrice, 6)} ${item.currency}\n${priceBasisLabels[item.priceBasis] || priceBasisLabels.unknown}\nДДС: ${item.vatRate == null ? "—" : `${number(item.vatRate, 6)}%`}\nРед: ${money(item.totalPrice, item.currency)}`,
        item.normalizedUnitPrice == null ? "Недостатъчни данни" : `${number(item.normalizedUnitPrice, 6)} ${item.currency}`
      ]), `Източник ${String(sourceNumber).padStart(2, "0")} · редове · продължение`);
    } else {
      layout.line(layout.y);
      layout.y += 18;
    }
  }
}

function renderAlert(pdf, layout, alert, index) {
  const { margin, width } = layout;
  const status = statuses[alert.status] || statuses.open;
  layout.setSection(`СИГНАЛИ И ДОКАЗАТЕЛСТВА  /  СИГНАЛ ${String(index + 1).padStart(2, "0")}`);
  const titleWidth = width - 185;
  const titleHeight = layout.wrap(alert.title, titleWidth - 18, { size: 16, bold: true }).length * 22.4;
  // Very long user/OCR text is streamed as paragraphs rather than clipped inside a fixed card.
  const compactTitle = titleHeight <= 100;
  const height = compactTitle ? Math.max(126, titleHeight + 89) : 108;
  layout.ensure(height + 55);
  layout.box(margin, layout.y, width, height, status.background);
  pdf.roundedRect(margin, layout.y, 4, height, 2).fill(status.color);
  layout.text(`СИГНАЛ ${String(index + 1).padStart(2, "0")}  /  ${typeLabels[alert.type] || "ОТКЛОНЕНИЕ"}`, margin + 17, layout.y + 14, width - 145, { size: 7.5, bold: true, color: status.color });
  layout.text(status.label, margin + width - 128, layout.y + 14, 110, { size: 8, bold: true, color: status.color, align: "right" });
  layout.text(compactTitle ? alert.title : "Отклонение за проверка", margin + 17, layout.y + 38, titleWidth - 18, { size: 16, bold: true, color: colors.forest });
  const amount = alert.estimatedAmount == null ? "Неоценен" : money(alert.estimatedAmount, alert.currency);
  const amountSize = [19, 16, 13, 10].find((size) => layout.wrap(amount, 150, { size, bold: true }).length === 1) || 10;
  layout.text(amount, margin + width - 167, layout.y + 41, 150, { size: amountSize, bold: true, align: "right", color: colors.forest });
  layout.text("ПРОГНОЗНО · БЕЗ ДДС", margin + width - 167, layout.y + 71, 150, { size: 7, color: colors.muted, align: "right" });
  layout.text(date(alert.issueDate), margin + 17, layout.y + height - 24, titleWidth, { size: 8, color: colors.muted });
  layout.y += height + 14;
  if (!compactTitle) layout.paragraph(alert.title, { size: 14, bold: true, color: colors.forest });
  layout.paragraph(alert.supplierName || "Без доставчик", { size: 10, bold: true, gap: 8 });
  layout.paragraph(alert.explanation, { size: 9.5, color: colors.muted, gap: 16 });
  if (alert.type === "price_increase" && alert.details) {
    const details = alert.details;
    layout.paragraph(`ИЗЧИСЛЕНИЕ БЕЗ ДДС\n(${number(details.currentUnitPrice, 6)} − ${number(details.baselineUnitPrice, 6)}) × ${number(details.quantity, 6)} ${details.unit || ""} = ${money(alert.estimatedAmount, alert.currency)}\nБрой предходни документи за медианата: ${details.baselineDocuments}.`,
      { size: 9, padding: 14, background: colors.mint, color: colors.forest, gap: 18 });
  }
  layout.ensure(115);
  layout.paragraph("Доказателства", { size: 12, bold: true, color: colors.forest, gap: 16 });
  renderEvidence(layout, alert);
  if (alert.note) {
    layout.ensure(60);
    layout.paragraph("Бележка към решението", { size: 10, bold: true, gap: 8 });
    layout.paragraph(alert.note, { size: 9, padding: 14, background: colors.light });
  }
  if (alert.decidedAt) layout.paragraph(`Последно решение: ${dateTime(alert.decidedAt)}`, { size: 8, color: colors.muted, gap: 8 });
  layout.paragraph(`Идентификатор на сигнала: ${alert.fingerprint}`, { size: 7, color: colors.muted, gap: 24 });
}

function renderMethodology(layout, analysis) {
  layout.setSection("ОБХВАТ И МЕТОДОЛОГИЯ");
  layout.ensure(225);
  layout.heading("Обхват и методология", "Как да четете резултатите в този отчет");
  const sections = [
    ["01  Прогнозен, а не реализиран ефект", "Сумите не доказват плащане или възстановени средства. Потвърждението обозначава отклонение, не спестени пари. Валутите не се смесват; сумите са без ДДС."],
    ["02  Без двойно броене", "За една фактура общият ефект е най-големият от припокриващите се сигнали, до известната ѝ нетна стойност. Различните ценови редове първо се сумират. Отхвърлените сигнали не участват."],
    ["03  Ценова база и история", `Праг за поскъпване: ${analysis.coverage.priceIncreaseThresholdPercent}% и минимум ${analysis.coverage.minimumPriceImpact} единици от валутата. Сравнение с медианата на последните до три по-ранни документа за същия доставчик, артикул, единица и валута. История от ${date(analysis.historyFrom)}. Неизвестни единици или ДДС база не се предполагат.`],
    ["04  Текущо състояние на данните", "Отчетът отразява текущите одобрени/експортирани документи и решения по избрания месец на документа, а не неизменим архив на откриванията. Договорните сигнали изискват проверка на AI-извлечените данни, анекси и периоди на доставка."]
  ];
  for (const [title, body] of sections) {
    layout.ensure(75);
    layout.paragraph(title, { size: 10, bold: true, color: colors.forest, gap: 6 });
    layout.paragraph(body, { size: 9, color: colors.muted, gap: 18 });
  }
}

function renderExpenseControlReport(analysis, companyName) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: "A4", margins: { top: 42, bottom: 42, left: 42, right: 42 }, autoFirstPage: false, bufferPages: true,
      info: { Title: `Контрол на разходите | ${analysis.month}`, Author: "Centche", Subject: "Месечен финансов контрол" } });
    const chunks = [];
    pdf.on("data", (chunk) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
    const fonts = registerPdfFonts(pdf);
    const layout = createLayout(pdf, fonts, analysis);
    renderOverview(pdf, layout, analysis, companyName);
    if (analysis.alerts.length) {
      layout.addPage("СИГНАЛИ И ДОКАЗАТЕЛСТВА");
      layout.heading("Отклонения за месеца", `${monthLabel(analysis.month)}  ·  Сигнали с конкретни източници: ${analysis.alerts.length}`);
      analysis.alerts.forEach((alert, index) => renderAlert(pdf, layout, alert, index));
    }
    renderMethodology(layout, analysis);
    const pages = pdf.bufferedPageRange();
    for (let index = pages.start; index < pages.start + pages.count; index += 1) {
      pdf.switchToPage(index);
      // Footer text sits outside the content flow; do not let PDFKit create a new page for it.
      pdf.page.margins.bottom = 0;
      layout.line(791);
      layout.text("CENTCHE  /  КОНТРОЛ НА РАЗХОДИТЕ", layout.margin, 805, 290, { size: 7, color: colors.muted });
      layout.text(`${index + 1} / ${pages.count}`, layout.margin + layout.width - 80, 805, 80, { size: 8, color: colors.muted, align: "right" });
    }
    pdf.end();
  });
}

async function generateExpenseControlReport(month, authContext) {
  const analysis = await getExpenseControlAnalysis(month, authContext);
  return {
    buffer: await renderExpenseControlReport(analysis, authContext.company.name),
    filename: `expense-control-${analysis.month}.pdf`,
    contentType: "application/pdf"
  };
}

module.exports = { generateExpenseControlReport, renderExpenseControlReport };
