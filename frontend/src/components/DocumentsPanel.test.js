import { fireEvent, render, screen, within } from '@testing-library/react';
import DocumentsPanel from './DocumentsPanel';
import { initialDocumentFilters } from '../hooks/useDocuments';

function props(overrides = {}) {
  return { documentFilters: initialDocumentFilters, documents: [], onClearFilters: jest.fn(), onDownloadMonthlyPdfReport: jest.fn(),
    onFilterChange: jest.fn(), onOpenDocument: jest.fn(), onRefresh: jest.fn(), reportMonth: '2026-11', setReportMonth: jest.fn(), ...overrides };
}

test('the document list keeps its original filters and table without type shortcut cards', () => {
  render(<DocumentsPanel {...props()} />);
  expect(screen.queryByRole('heading', { name: 'Строителство' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Всички типове' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('От дата')).toBeInTheDocument();
  expect(screen.getByLabelText('Тип документ')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'PDF отчет за месец' })).toBeInTheDocument();
});

test('a group-specific list limits subtype choices while preserving normal filtering', () => {
  const filters = { ...initialDocumentFilters, supplier: 'Supplier', status: 'approved' };
  const values = props({ documentFilters: filters });
  render(<DocumentsPanel {...values} documentTypes={['construction_estimate', 'construction_act', 'construction_offer', 'construction_protocol']} showMonthlyReport={false} />);
  const select = screen.getByLabelText('Тип документ');
  expect(within(select).getAllByRole('option')).toHaveLength(5);
  expect(within(select).queryByRole('option', { name: 'Фактура' })).not.toBeInTheDocument();
  fireEvent.change(select, { target: { value: 'construction_offer' } });
  expect(values.onFilterChange).toHaveBeenLastCalledWith({ ...filters, documentType: 'construction_offer' });
  expect(screen.queryByRole('button', { name: 'PDF отчет за месец' })).not.toBeInTheDocument();
});

test('existing construction rows open normally and empty results preserve the original message', () => {
  const values = props({ documentFilters: { ...initialDocumentFilters, documentType: 'construction_act' },
    documents: [{ id: 'act-1', documentType: 'construction_act', date: '2026-11-01', startDate: '2026-11-01', endDate: '2026-11-30', supplierName: 'Builder', status: 'uploaded' }] });
  const { rerender } = render(<DocumentsPanel {...values} />);
  fireEvent.click(screen.getByRole('cell', { name: 'Строителен акт' }));
  expect(values.onOpenDocument).toHaveBeenCalledWith('act-1');
  expect(screen.getByRole('cell', { name: '2026-11-01 – 2026-11-30' })).toBeInTheDocument();
  rerender(<DocumentsPanel {...values} documents={[]} />);
  expect(screen.getByText('Няма документи по тези филтри.')).toBeInTheDocument();
  expect(screen.queryByRole('cell', { name: 'Строителен акт' })).not.toBeInTheDocument();
});
