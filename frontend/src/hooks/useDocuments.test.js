import { act, renderHook } from '@testing-library/react';
import { useDocuments } from './useDocuments';
import { listDocuments } from '../services/documentService';

jest.mock('../services/documentService');
const auth = { token: 'test-token' };

beforeEach(() => { jest.resetAllMocks(); });

test('a legacy server that ignores the group is rejected instead of displaying its financial documents', async () => {
  const onError = jest.fn();
  listDocuments.mockResolvedValue({ documents: [{ id: 'invoice-1', documentType: 'invoice' }] });
  const { result } = renderHook(() => useDocuments(auth, onError, 'automotive'));
  await act(async () => { await result.current.loadDocuments(); });
  expect(result.current.documents).toEqual([]);
  expect(onError).toHaveBeenCalledWith(expect.stringContaining('категорията'));
});

test('the financial inbox preserves invoice/receipt and unclassified upload records only', async () => {
  const rows = ['invoice', 'receipt', null, 'other'].map((documentType, index) => ({ id: String(index), documentType }));
  listDocuments.mockResolvedValue({ documentGroup: 'expense', documents: rows });
  const { result } = renderHook(() => useDocuments(auth, jest.fn(), 'expense'));
  await act(async () => { await result.current.loadDocuments(); });
  expect(result.current.documents).toEqual(rows);
});

test('an older unfiltered response cannot overwrite a newer correctly scoped list', async () => {
  let resolveOld;
  const onError = jest.fn();
  listDocuments.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
    .mockResolvedValueOnce({ documentGroup: 'construction', documents: [{ id: 'act-1', documentType: 'construction_act' }] });
  const { result } = renderHook(() => useDocuments(auth, onError, 'construction'));
  let first;
  act(() => { first = result.current.loadDocuments(); });
  await act(async () => { await result.current.loadDocuments(); });
  await act(async () => { resolveOld({ documents: [{ id: 'old-invoice', documentType: 'invoice' }] }); await first; });
  expect(result.current.documents.map((row) => row.id)).toEqual(['act-1']);
  expect(onError).not.toHaveBeenCalled();
});

test('switching a category clears prior state before loading the new category', async () => {
  const onError = jest.fn();
  listDocuments.mockResolvedValueOnce({ documentGroup: 'construction', documents: [{ id: 'act-1', documentType: 'construction_act' }] })
    .mockResolvedValueOnce({ documentGroup: 'automotive', documents: [{ id: 'service-1', documentType: 'service_protocol' }] });
  const { result, rerender } = renderHook(({ group }) => useDocuments(auth, onError, group), { initialProps: { group: 'construction' } });
  await act(async () => { await result.current.loadDocuments(); });
  rerender({ group: 'automotive' });
  expect(result.current.documents).toEqual([]);
  await act(async () => { await result.current.loadDocuments(); });
  expect(result.current.documents.map((row) => row.id)).toEqual(['service-1']);
});

test('hidden fields from another category are omitted from financial and construction requests', async () => {
  const onError = jest.fn();
  listDocuments.mockResolvedValue({ documentGroup: 'expense', documents: [] });
  const { result, rerender } = renderHook(({ group }) => useDocuments(auth, onError, group), { initialProps: { group: 'expense' } });
  await act(async () => { await result.current.loadDocuments({ vin: 'OLDVIN', registrationNumber: 'OLDREG', startDateFrom: '2026-01-01', supplier: 'Supplier', amountMin: '10' }); });
  expect(listDocuments).toHaveBeenLastCalledWith({ supplier: 'Supplier', amountMin: '10', documentGroup: 'expense' }, auth.token);
  listDocuments.mockResolvedValue({ documentGroup: 'construction', documents: [] });
  rerender({ group: 'construction' });
  await act(async () => { await result.current.loadDocuments({ vin: 'OLDVIN', currency: 'USD', supplier: 'Supplier', startDateFrom: '2026-01-01', endDateTo: '2026-12-31' }); });
  expect(listDocuments).toHaveBeenLastCalledWith({ startDateFrom: '2026-01-01', endDateTo: '2026-12-31', documentGroup: 'construction' }, auth.token);
});
