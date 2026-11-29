import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExpenseControlPage from './ExpenseControlPage';
import { downloadExpenseControlReport, getExpenseControlOverview, getExpenseControlPrices, saveExpenseControlDecision } from '../services/expenseControlService';

jest.mock('react-router-dom', () => ({ Link: ({ to, children }) => <a href={to}>{children}</a> }));
jest.mock('../services/expenseControlService');
jest.mock('../utils/date', () => ({ getCurrentMonthValue: () => '2026-11' }));

const auth = { token: 'session-token', membership: { role: 'owner' } };
const evidence = (id, price) => ({ sourceType: 'document', documentId: id, documentNumber: id, issueDate: '2026-11-10', supplierName: 'Доставчик А',
  totalAmount: price * 12, netAmount: price * 10, currency: 'EUR', itemIndex: 0, itemName: 'Хостинг', quantity: 10,
  unit: 'бр', unitPrice: price, totalPrice: price * 10, priceBasis: 'net', vatRate: 20, normalizedUnitPrice: price, comparable: true });
const alert = { fingerprint: 'a'.repeat(64), type: 'price_increase', title: 'Увеличение на единична цена: 20%', supplierName: 'Доставчик А',
  issueDate: '2026-11-10', currency: 'EUR', estimatedAmount: 20, explanation: 'Сравнение на едни и същи артикули без ДДС.', status: 'open', note: '', decidedAt: null,
  details: { currentUnitPrice: 12, baselineUnitPrice: 10, quantity: 10, unit: 'бр', baselineDocuments: 1 }, evidence: [evidence('old', 10), evidence('new', 12)] };

function overview(overrides = {}) {
  return { month: '2026-11', historyFrom: '2025-11-01', summary: { total: 1, open: 1, confirmed: 0, dismissed: 0, unquantified: 0,
    estimatedExposure: [{ currency: 'EUR', amount: 20 }], confirmedExposure: [] },
  coverage: { checkedDocuments: 1, historyDocuments: 2, comparableItemRows: 2, itemRows: 2, priceIncreaseThresholdPercent: 15, minimumPriceImpact: 5 },
  alerts: [alert], pagination: { page: 1, pages: 1, total: 1, limit: 20 }, ...overrides };
}

function availability(month, status = 'approved') {
  const counts = { totalDocuments: 1, approvedDocuments: status === 'approved' ? 1 : 0,
    needsReviewDocuments: status === 'needs_review' ? 1 : 0, uploadedDocuments: 0, processingDocuments: 0, failedDocuments: 0, otherDocuments: 0 };
  const empty = { ...counts, totalDocuments: 0, approvedDocuments: 0, needsReviewDocuments: 0 };
  return { totals: counts, undated: empty, selectedMonth: { month, ...(month === '2026-08' ? counts : empty) },
    suggestedMonth: '2026-08', latestApprovedMonth: status === 'approved' ? '2026-08' : null,
    months: [{ month: '2026-08', ...counts }], monthCount: 1 };
}

function noSignalsOverview(month, status = 'approved') {
  const checked = month === '2026-08' && status === 'approved' ? 1 : 0;
  return overview({ alerts: [], summary: { total: 0, open: 0, confirmed: 0, dismissed: 0, unquantified: 0, estimatedExposure: [], confirmedExposure: [] },
    coverage: { ...overview().coverage, checkedDocuments: checked, historyDocuments: checked },
    pagination: { page: 1, pages: 0, total: 0 }, availability: availability(month, status) });
}

beforeEach(() => {
  jest.resetAllMocks();
  getExpenseControlOverview.mockResolvedValue(overview());
  getExpenseControlPrices.mockResolvedValue({ prices: [evidence('old', 10), { ...evidence('legacy', 12), comparable: false, unit: null, normalizedUnitPrice: null }],
    pagination: { page: 1, pages: 1, total: 2, limit: 20 } });
  saveExpenseControlDecision.mockResolvedValue({ status: 'confirmed' });
  downloadExpenseControlReport.mockResolvedValue(undefined);
});

test('shows loading, real monthly metrics and links each source row to its document', async () => {
  const openDocument = jest.fn().mockResolvedValue(true);
  render(<ExpenseControlPage auth={auth} onOpenDocument={openDocument} />);
  expect(screen.getByText('Анализ на одобрените документи…')).toBeInTheDocument();
  expect(await screen.findByText(alert.title)).toBeInTheDocument();
  expect(screen.getByText('2 с историята')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Доказателства · 2 източника'));
  const buttons = screen.getAllByRole('button', { name: 'Отвори оригинала и данните' });
  fireEvent.click(buttons[0]);
  fireEvent.click(buttons[1]);
  await waitFor(() => expect(openDocument.mock.calls).toEqual([['old'], ['new']]));
});

test('saves a human decision with its note, reloads metrics and supports dismissal/reopening', async () => {
  let status = 'open';
  getExpenseControlOverview.mockImplementation(async () => overview({ alerts: [{ ...alert, status }], summary: { ...overview().summary, confirmed: status === 'confirmed' ? 1 : 0 } }));
  saveExpenseControlDecision.mockImplementation(async (_fingerprint, body) => { status = body.status; return { status }; });
  render(<ExpenseControlPage auth={auth} onOpenDocument={jest.fn()} />);
  await screen.findByText(alert.title);
  const month = screen.getByLabelText('Месец за анализ').value;
  fireEvent.change(screen.getByLabelText('Бележка към решението'), { target: { value: 'Доставчикът потвърди разликата.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Потвърди отклонението' }));
  await waitFor(() => expect(saveExpenseControlDecision).toHaveBeenCalledWith(alert.fingerprint, { month, status: 'confirmed', note: 'Доставчикът потвърди разликата.' }, auth.token));
  await screen.findByRole('button', { name: 'Върни за проверка' });
  fireEvent.click(screen.getByRole('button', { name: 'Отхвърли сигнала' }));
  await waitFor(() => expect(saveExpenseControlDecision.mock.calls[1][1].status).toBe('dismissed'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Върни за проверка' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Върни за проверка' }));
  await waitFor(() => expect(saveExpenseControlDecision.mock.calls[2][1].status).toBe('open'));
});

test('keeps a failed decision visible and explains stale evidence errors', async () => {
  saveExpenseControlDecision.mockRejectedValue(new Error('Сигналът вече не е в текущия анализ.'));
  render(<ExpenseControlPage auth={auth} onOpenDocument={jest.fn()} />);
  await screen.findByText(alert.title);
  fireEvent.click(screen.getByRole('button', { name: 'Потвърди отклонението' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Сигналът вече не е в текущия анализ.');
  expect(screen.getByText(alert.title)).toBeInTheDocument();
});

test('history retains incomplete legacy rows, accepts supplier/item filters and opens originals', async () => {
  const openDocument = jest.fn().mockResolvedValue(true);
  render(<ExpenseControlPage auth={auth} onOpenDocument={openDocument} />);
  await screen.findByText(alert.title);
  fireEvent.click(screen.getByRole('button', { name: 'История на цените' }));
  expect(await screen.findByText('Недостатъчни данни за сравнение')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Доставчик'), { target: { value: 'Доставчик А' } });
  fireEvent.change(screen.getByLabelText('Артикул / услуга'), { target: { value: 'Хостинг' } });
  fireEvent.click(screen.getByRole('button', { name: 'Покажи историята' }));
  await waitFor(() => expect(getExpenseControlPrices).toHaveBeenLastCalledWith(expect.objectContaining({ supplier: 'Доставчик А', item: 'Хостинг', page: 1 }), auth.token));
  fireEvent.click(await screen.findByRole('button', { name: '№ old · ред 1' }));
  expect(openDocument).toHaveBeenCalledWith('old');
});

test('downloads the selected monthly PDF and shows export failures', async () => {
  render(<ExpenseControlPage auth={auth} onOpenDocument={jest.fn()} />);
  await screen.findByText(alert.title);
  fireEvent.click(screen.getByRole('button', { name: 'Месечен PDF отчет' }));
  await waitFor(() => expect(downloadExpenseControlReport).toHaveBeenCalledWith(screen.getByLabelText('Месец за анализ').value, auth.token));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Месечен PDF отчет' })).toBeEnabled());
  downloadExpenseControlReport.mockRejectedValueOnce(new Error('Отчетът не може да се изтегли.'));
  fireEvent.click(screen.getByRole('button', { name: 'Месечен PDF отчет' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Отчетът не може да се изтегли.');
});

test('handles empty data and recovers from a failed analysis using refresh', async () => {
  getExpenseControlOverview.mockRejectedValueOnce(new Error('Временен проблем с анализа.'));
  getExpenseControlOverview.mockResolvedValue(overview({ alerts: [], coverage: { ...overview().coverage, checkedDocuments: 0 }, pagination: { page: 1, pages: 0, total: 0 } }));
  render(<ExpenseControlPage auth={auth} onOpenDocument={jest.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Временен проблем с анализа.');
  expect(screen.getByRole('button', { name: 'Месечен PDF отчет' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Обнови анализа' }));
  expect(await screen.findByText('Все още няма одобрени документи за този месец')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Към качване на документи' })).toHaveAttribute('href', '/workspace');
});

test('changing month ignores a late response for the old month and resets filters', async () => {
  let resolveOld;
  getExpenseControlOverview.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
  getExpenseControlOverview.mockResolvedValue(overview({ alerts: [], pagination: { page: 1, pages: 0, total: 0 } }));
  render(<ExpenseControlPage auth={auth} onOpenDocument={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Месец за анализ'), { target: { value: '2025-02' } });
  await screen.findByText('Няма сигнали по избраните филтри');
  await act(async () => { resolveOld(overview()); });
  expect(screen.queryByText(alert.title)).not.toBeInTheDocument();
  expect(getExpenseControlOverview).toHaveBeenLastCalledWith(expect.objectContaining({ month: '2025-02', page: 1, status: '', type: '' }), auth.token);
});

test('opens an available issue month automatically, then respects a manually chosen empty month', async () => {
  getExpenseControlOverview.mockImplementation(async ({ month }) => noSignalsOverview(month));
  render(<ExpenseControlPage auth={auth} onOpenDocument={jest.fn()} />);
  await screen.findByRole('region', { name: 'Налични документи и статус' });
  await waitFor(() => expect(screen.getByLabelText('Месец за анализ')).toHaveValue('2026-08'));
  expect(screen.getByText(/Показваме август 2026/)).toBeInTheDocument();
  expect(screen.getByText('Проверени документи').closest('article')).toHaveTextContent('1');
  expect(screen.getByText(/За сравнение на цени е нужен поне един по-ранен/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Месец за анализ'), { target: { value: '2026-11' } });
  await screen.findByText('Все още няма одобрени документи за този месец');
  expect(screen.getByLabelText('Месец за анализ')).toHaveValue('2026-11');
  expect(screen.queryByText(/Показваме август 2026/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Месеци с документи'), { target: { value: '2026-08' } });
  await waitFor(() => expect(getExpenseControlOverview).toHaveBeenLastCalledWith(expect.objectContaining({ month: '2026-08' }), auth.token));
});

test('shows an existing document awaiting approval without inventing approved totals or asking for a new upload', async () => {
  getExpenseControlOverview.mockImplementation(async ({ month }) => noSignalsOverview(month, 'needs_review'));
  render(<ExpenseControlPage auth={auth} onOpenDocument={jest.fn()} />);
  expect(await screen.findByText('Наличните документи още не са готови за анализ')).toBeInTheDocument();
  expect(screen.getByText('Налични документи').closest('article')).toHaveTextContent('1');
  expect(screen.getByText('Чакат одобрение').closest('article')).toHaveTextContent('1');
  expect(screen.getByText('Проверени документи').closest('article')).toHaveTextContent('0');
  expect(screen.getByRole('link', { name: 'Прегледай наличните документи' })).toHaveAttribute('href', '/documents');
  expect(screen.queryByRole('link', { name: 'Към качване на документи' })).not.toBeInTheDocument();
});
