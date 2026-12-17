import { fireEvent, render, screen } from '@testing-library/react';
import ReviewPanel from './ReviewPanel';

jest.mock('./DocumentPreview', () => () => <div data-testid="document-preview" />);

const draft = {
  issueDate: '2026-07-18',
  supplierName: 'Supplier',
  recipientName: 'Recipient',
  documentType: 'invoice',
  documentNumber: 'INV-1',
  totalAmount: 100,
  vatAmount: 20,
  currency: 'BGN',
  paymentMethod: 'bank_transfer',
  category: 'Office',
  netAmount: 80,
  needsReview: false,
  reviewReasons: [],
  warnings: []
};

test('disables review and approval actions while saving', () => {
  render(
    <ReviewPanel
      draft={draft}
      onApprove={jest.fn()}
      onSaveReview={jest.fn()}
      onUpdateDraft={jest.fn()}
      result={{ id: 'doc-1', status: 'needs_review' }}
      saving
      token="token-1"
    />
  );

  const buttons = screen.getAllByRole('button');

  expect(buttons).toHaveLength(2);
  expect(buttons[0]).toBeDisabled();
  expect(buttons[1]).toBeDisabled();
});

test('keeps review and approval actions available when not saving', () => {
  render(
    <ReviewPanel
      draft={draft}
      onApprove={jest.fn()}
      onSaveReview={jest.fn()}
      onUpdateDraft={jest.fn()}
      result={{ id: 'doc-1', status: 'needs_review' }}
      saving={false}
      token="token-1"
    />
  );

  const buttons = screen.getAllByRole('button');

  expect(buttons).toHaveLength(2);
  expect(buttons[0]).toBeEnabled();
  expect(buttons[1]).toBeEnabled();
});

test('allows saving an incomplete low-confidence document without triggering approval', () => {
  const save = jest.fn();
  const approve = jest.fn();
  render(<ReviewPanel draft={{ ...draft, documentNumber: null, supplierVatNumber: null,
    netAmount: null, confidence: 0.3, needsReview: true,
    reviewReasons: ['document_number_missing', 'supplier_vat_missing', 'net_amount_missing', 'low_confidence'] }}
    result={{ id: 'doc-1', status: 'needs_review' }} onUpdateDraft={jest.fn()} onSaveReview={save} onApprove={approve} />);

  expect(screen.getByText(/Можеш да запазиш документа и с празни полета/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Запази документа' }));
  expect(save).toHaveBeenCalledTimes(1);
  expect(approve).not.toHaveBeenCalled();
});

test('exposes document identity fields needed to correct an invoice before approval', () => {
  const update = jest.fn();
  render(<ReviewPanel draft={draft} result={{ id: 'doc-1', status: 'needs_review' }}
    onUpdateDraft={update} onApprove={jest.fn()} onSaveReview={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Номер на документа'), { target: { value: 'INV-2' } });
  fireEvent.change(screen.getByLabelText('ЕИК / ДДС номер на доставчика'), { target: { value: 'BG123456789' } });
  fireEvent.change(screen.getByLabelText('ЕИК / ДДС номер на получателя'), { target: { value: 'BG987654321' } });
  fireEvent.change(screen.getByLabelText('Вид документ'), { target: { value: 'receipt' } });
  expect(update.mock.calls).toEqual([
    ['documentNumber', 'INV-2'], ['supplierVatNumber', 'BG123456789'],
    ['recipientVatNumber', 'BG987654321'], ['documentType', 'receipt']
  ]);
});

test('requires explicit manual confirmation to approve a low-confidence document', () => {
  const approve = jest.fn();
  const lowConfidenceDraft = { ...draft, confidence: 0.72, needsReview: true, reviewReasons: ['low_confidence'] };
  render(<ReviewPanel draft={lowConfidenceDraft} result={{ id: 'doc-1', status: 'needs_review' }}
    onUpdateDraft={jest.fn()} onApprove={approve} onSaveReview={jest.fn()} />);

  expect(screen.getByRole('button', { name: 'Запази документа' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Одобри документа' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /Проверих данните по оригиналния документ/ }));
  expect(screen.getByRole('button', { name: 'Одобри документа' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Одобри документа' }));
  expect(approve).toHaveBeenCalledWith({ confirmLowConfidence: true });
  expect(lowConfidenceDraft.confidence).toBe(0.72);
});

test('resets manual confirmation after document data changes', () => {
  const lowConfidenceDraft = { ...draft, confidence: 0.72, needsReview: true, reviewReasons: ['low_confidence'] };
  const props = { result: { id: 'doc-1', status: 'needs_review' }, onUpdateDraft: jest.fn(), onApprove: jest.fn(), onSaveReview: jest.fn() };
  const { rerender } = render(<ReviewPanel {...props} draft={lowConfidenceDraft} />);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByRole('checkbox')).toBeChecked();

  const correctedDraft = { ...lowConfidenceDraft, recipientName: 'Corrected recipient' };
  rerender(<ReviewPanel {...props} draft={correctedDraft} />);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Одобри документа' })).toBeDisabled();

  fireEvent.click(screen.getByRole('checkbox'));
  rerender(<ReviewPanel {...props} result={{ id: 'doc-2', status: 'needs_review' }} draft={correctedDraft} />);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
});

test('does not request a low-confidence override for ordinary approval', () => {
  const approve = jest.fn();
  render(<ReviewPanel draft={draft} result={{ id: 'doc-1', status: 'needs_review' }}
    onUpdateDraft={jest.fn()} onApprove={approve} onSaveReview={jest.fn()} />);
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Одобри документа' }));
  expect(approve).toHaveBeenCalledWith({ confirmLowConfidence: false });
});

test('allows reviewing the unit, price basis and line VAT without inventing defaults', () => {
  const update = jest.fn();
  render(<ReviewPanel draft={{ ...draft, items: [{ name: 'Service', quantity: 2, unitPrice: 10, totalPrice: 20 }] }}
    result={{ id: 'doc-1', status: 'needs_review' }} onUpdateDraft={update} onApprove={jest.fn()} onSaveReview={jest.fn()} token="token" />);
  fireEvent.click(screen.getByText('Редове и ценова база за финансов контрол (1)'));
  expect(screen.getByLabelText('Мерна единица')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Мерна единица'), { target: { value: 'месец' } });
  fireEvent.change(screen.getByLabelText('Ценова база'), { target: { value: 'net' } });
  fireEvent.change(screen.getByLabelText('ДДС ставка (%)'), { target: { value: '20' } });
  expect(update.mock.calls).toEqual([['items.0.unit', 'месец'], ['items.0.priceBasis', 'net'], ['items.0.vatRate', 20]]);
});

test('explains reconciled zero-VAT amounts and lets the user confirm USD for an ambiguous dollar symbol', () => {
  const update = jest.fn();
  render(<ReviewPanel draft={{ ...draft, totalAmount: 110, netAmount: 110, vatAmount: 0, currency: null, currencySymbol: '$',
    reviewReasons: ['currency_missing'], needsReview: true,
    amountReconciliation: { method: 'zero_vat_subtotal_shipping', subtotalAmount: 100, shippingAmount: 10, totalAmount: 110, sourceRowCount: 2 } }}
    result={{ id: 'doc-1', status: 'needs_review' }} onUpdateDraft={update} onApprove={jest.fn()} onSaveReview={jest.fn()} token="token" />);
  expect(screen.getByText('Сумите са съгласувани с оригиналния документ.')).toBeInTheDocument();
  expect(screen.getByText(/Потвърди валутата: в документа е изписано само/)).toBeInTheDocument();
  expect(screen.getByLabelText('Сума без ДДС')).toHaveValue(110);
  expect(screen.getByLabelText('ДДС')).toHaveValue(0);
  fireEvent.change(screen.getByLabelText('Валута'), { target: { value: 'USD' } });
  expect(update).toHaveBeenCalledWith('currency', 'USD');
});

test.each(['invoice', 'service_protocol', 'construction_act'])('review fields stay within %s even when unrelated values exist in the payload', (documentType) => {
  render(<ReviewPanel draft={{ ...draft, documentType, vin: 'TESTVIN', registrationNumber: 'CB1234AB', customerName: 'Client',
    startDate: '2026-01-01', endDate: '2026-02-01', repairs: [], parts: [], materials: [], deadlines: [] }}
    result={{ id: 'doc-1', status: 'needs_review' }} onUpdateDraft={jest.fn()} onApprove={jest.fn()} onSaveReview={jest.fn()} token="token" />);
  if (documentType === 'invoice') {
    expect(screen.getByLabelText('ДДС')).toBeInTheDocument();
    expect(screen.queryByLabelText('VIN')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Начална дата')).not.toBeInTheDocument();
  } else if (documentType === 'service_protocol') {
    expect(screen.getByLabelText('VIN')).toHaveValue('TESTVIN');
    expect(screen.getByLabelText('Клиент')).toHaveValue('Client');
    expect(screen.queryByLabelText('ДДС')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Начална дата')).not.toBeInTheDocument();
  } else {
    expect(screen.getByLabelText('Начална дата')).toHaveValue('2026-01-01');
    expect(screen.queryByLabelText('VIN')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Клиент')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Сума без ДДС')).not.toBeInTheDocument();
  }
});
