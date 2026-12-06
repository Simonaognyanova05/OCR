import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DocumentGroupPage from './DocumentGroupPage';
import { listDocuments } from '../services/documentService';

jest.mock('../services/documentService');

const auth = { token: 'test-token' };

beforeEach(() => {
  jest.resetAllMocks();
  listDocuments.mockResolvedValue({ documentGroup: 'construction', documents: [{ id: 'act-1', documentType: 'construction_act', date: '2026-11-01', status: 'uploaded' }] });
});

test('construction page requests its full group from the server and keeps that group when filters are cleared', async () => {
  const onCreate = jest.fn();
  const onOpenDocument = jest.fn().mockResolvedValue(true);
  render(<DocumentGroupPage auth={auth} documentGroup="construction" onCreate={onCreate} onOpenDocument={onOpenDocument} />);
  expect(await screen.findByRole('cell', { name: 'Строителен акт' })).toBeInTheDocument();
  expect(listDocuments).toHaveBeenLastCalledWith(expect.objectContaining({ documentGroup: 'construction', documentType: '' }), auth.token);
  fireEvent.change(screen.getByLabelText('Тип документ'), { target: { value: 'construction_act' } });
  await waitFor(() => expect(listDocuments).toHaveBeenLastCalledWith(expect.objectContaining({ documentGroup: 'construction', documentType: 'construction_act' }), auth.token));
  fireEvent.click(screen.getByRole('button', { name: 'Изчисти филтрите' }));
  await waitFor(() => expect(listDocuments).toHaveBeenLastCalledWith(expect.objectContaining({ documentGroup: 'construction', documentType: '' }), auth.token));
  fireEvent.click(await screen.findByRole('cell', { name: 'Строителен акт' }));
  expect(onOpenDocument).toHaveBeenCalledWith('act-1');
  fireEvent.click(screen.getByRole('button', { name: 'Добави строителен документ' }));
  expect(onCreate).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'PDF отчет за месец' })).not.toBeInTheDocument();
});

test('automotive deep links load their own group and display request failures instead of an empty-list claim', async () => {
  listDocuments.mockRejectedValue(new Error('Няма връзка с API.'));
  render(<DocumentGroupPage auth={auth} documentGroup="automotive" onCreate={jest.fn()} onOpenDocument={jest.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Няма връзка с API.');
  expect(listDocuments).toHaveBeenCalledWith(expect.objectContaining({ documentGroup: 'automotive' }), auth.token);
  expect(screen.queryByText('Няма документи по тези филтри.')).not.toBeInTheDocument();
});

test('a construction list never renders invoices or receipts from a mixed server response', async () => {
  listDocuments.mockResolvedValue({ documentGroup: 'construction', documents: [
    { id: 'invoice-1', documentType: 'invoice', date: '2026-11-01' },
    { id: 'receipt-1', documentType: 'receipt', date: '2026-11-01' },
    { id: 'act-1', documentType: 'construction_act', date: '2026-11-01' },
  ] });
  render(<DocumentGroupPage auth={auth} documentGroup="construction" onCreate={jest.fn()} onOpenDocument={jest.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('категорията');
  expect(screen.queryByRole('cell', { name: 'Фактура' })).not.toBeInTheDocument();
  expect(screen.queryByRole('cell', { name: 'Касова бележка' })).not.toBeInTheDocument();
});
