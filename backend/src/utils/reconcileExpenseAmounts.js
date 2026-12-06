function cents(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const amount = Math.round(value * 100);
  return Number.isSafeInteger(amount) ? amount : null;
}

function parsePrintedAmount(value) {
  const compact = value.replace(/[\s'’]/gu, "");
  const match = /^(\d[\d.,]*)([.,])(\d{2})$/.exec(compact);
  if (!match) return null;
  const [whole, separator, fraction] = match.slice(1);
  const thousands = separator === "." ? "," : ".";
  if (whole.includes(separator)) return null;
  if (whole.includes(thousands) && !new RegExp(`^\\d{1,3}(?:\\${thousands}\\d{3})+$`).test(whole)) return null;
  return cents(Number(`${whole.split(thousands).join("")}.${fraction}`));
}

function readSummaryAmounts(text) {
  const values = { subtotal: [], shipping: [], total: [] };
  const labels = /\b(SUB\s*TOTAL|SHIPPING|DELIVERY|GRAND\s+TOTAL|TOTAL)\s*:\s*(?:(USD|EUR|BGN|AUD|CAD|NZD|US\$|[$€£])\s*)?(\d[\d.,\u00a0 '\u202f’]*[.,]\d{2})(?![\d.,])/giu;
  for (const match of text.matchAll(labels)) {
    const label = match[1].toUpperCase().replace(/\s/g, "");
    const key = label === "SUBTOTAL" ? "subtotal" : ["SHIPPING", "DELIVERY"].includes(label) ? "shipping" : "total";
    const amount = parsePrintedAmount(match[3]);
    if (amount === null) return null;
    values[key].push({ amount, marker: (match[2] || "").toUpperCase() });
  }
  const summary = {};
  const markers = new Set();
  for (const key of Object.keys(values)) {
    const found = values[key];
    if (!found.length) return null;
    const amounts = new Set(found.map((entry) => entry.amount));
    if (amounts.size > 1) return null;
    summary[key] = found.length ? found[0].amount : 0;
    found.forEach((entry) => { if (entry.marker) markers.add(entry.marker); });
  }
  // Do not reconcile values carrying different currency markers.
  if (markers.size > 1) return null;
  return summary;
}

function reconcileExpenseAmounts(data, pageTexts) {
  if (!Array.isArray(pageTexts) || !pageTexts.length || pageTexts.some((text) => typeof text !== "string" || !text.trim())) return data;
  const text = pageTexts.join("\n");
  const summary = readSummaryAmounts(text);
  if (!summary || !summary.total || summary.subtotal + summary.shipping !== summary.total) return data;
  // Additional adjustments, negative charges, or non-zero rates make this
  // narrow zero-VAT derivation insufficient; leave those cases for review.
  if (/\b(?:discount|surcharge|handling|tax\s+included|VAT\s+included|GST\s+included)\b|отстъпка|включен\s+ДДС/iu.test(text)) return data;
  const rates = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)];
  const items = Array.isArray(data.items) ? data.items : [];
  if (!items.length || rates.length !== items.length || rates.some((match) => Number(match[1].replace(",", ".")) !== 0)) return data;
  let itemSubtotal = 0;
  for (const item of items) {
    if (item.vatRate !== 0 || cents(item.totalPrice) === null || !(item.quantity > 0) || !(item.unitPrice > 0)
      || Math.abs(item.quantity * item.unitPrice - item.totalPrice) > 0.02) return data;
    itemSubtotal += cents(item.totalPrice);
  }
  if (itemSubtotal !== summary.subtotal || !Number.isSafeInteger(itemSubtotal)) return data;
  if (data.totalAmount !== null && data.totalAmount !== undefined && cents(data.totalAmount) !== summary.total) return data;
  if (data.vatAmount !== null && data.vatAmount !== undefined && data.vatAmount !== 0) return data;
  const net = cents(data.netAmount);
  if (net !== null && net !== summary.total && net !== summary.subtotal) return data;

  return {
    ...data,
    totalAmount: summary.total / 100,
    netAmount: summary.total / 100,
    vatAmount: 0,
    amountReconciliation: {
      method: "zero_vat_subtotal_shipping",
      subtotalAmount: summary.subtotal / 100,
      shippingAmount: summary.shipping / 100,
      totalAmount: summary.total / 100,
      sourceRowCount: items.length
    }
  };
}

module.exports = { reconcileExpenseAmounts };
