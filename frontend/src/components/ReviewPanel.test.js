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
