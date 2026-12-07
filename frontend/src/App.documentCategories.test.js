import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { useAuth } from './hooks/useAuth';
import { useDashboard } from './hooks/useDashboard';
import { useHealth } from './hooks/useHealth';
import { getCompanyProfile } from './services/companyService';
import { extractDocument, getDocument, listDocuments } from './services/documentService';

jest.mock('react-router-dom', () => jest.requireActual('react-router'));
jest.mock('./hooks/useAuth');
jest.mock('./hooks/useDashboard');
jest.mock('./hooks/useHealth');
jest.mock('./services/companyService');
jest.mock('./services/documentService');
jest.mock('./components/DocumentPreview', () => () => <div data-testid="document-preview" />);

const auth = { token: 'test-token', user: { email: 'test@example.com' }, company: { name: 'Company', plan: 'free' }, membership: { role: 'owner' } };

beforeEach(() => {
  jest.resetAllMocks();
  useAuth.mockReturnValue({ auth, companyDraft: auth.company, saveAuth: jest.fn(), logout: jest.fn(), updateCompanyDraft: jest.fn() });
  useDashboard.mockReturnValue({ dashboard: null, loadDashboard: jest.fn() });
  useHealth.mockReturnValue({ ok: true, model: 'test' });
  getCompanyProfile.mockResolvedValue({ company: auth.company });
  listDocuments.mockImplementation(async ({ documentGroup }) => ({ documentGroup, documents: documentGroup === 'automotive'
    ? [{ id: 'service-1', documentType: 'service_protocol', customerName: 'Client' }]
    : documentGroup === 'construction' ? [{ id: 'act-1', documentType: 'construction_act' }] : [] }));
});

test('opening an automotive record selects its upload mode and changing category clears its review fields', async () => {
  window.history.pushState({}, '', '/documents/automotive');
  getDocument.mockResolvedValue({ id: 'service-1', document_type: 'service_protocol', status: 'needs_review',
    data: { documentType: 'service_protocol', vin: 'TESTVIN', registrationNumber: 'CB1234AB', customerName: 'Client', repairs: [], parts: [] } });
  render(<App />);
  fireEvent.click(await screen.findByRole('cell', { name: 'Сервизен протокол' }));
  await screen.findByRole('heading', { name: 'Автосервизен документ' });
  expect(screen.getByLabelText('VIN')).toHaveValue('TESTVIN');
  expect(screen.getByRole('button', { name: 'Автосервиз' })).toHaveClass('selected');
  expect(screen.getByLabelText('Вид документ')).toHaveValue('service_protocol');
  fireEvent.click(screen.getByRole('button', { name: 'Фактура / бележка' }));
  expect(screen.queryByLabelText('VIN')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Вид документ')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Фактура / бележка' })).toHaveClass('selected');
  expect(extractDocument).not.toHaveBeenCalled();
});

test('opening a construction record selects its actual subtype and only its schedule form', async () => {
  window.history.pushState({}, '', '/documents/construction');
  getDocument.mockResolvedValue({ id: 'act-1', document_type: 'construction_act', status: 'needs_review',
    data: { documentType: 'construction_act', startDate: '2026-01-01', endDate: '2026-02-01', materials: [], deadlines: [] } });
  render(<App />);
  fireEvent.click(await screen.findByRole('cell', { name: 'Строителен акт' }));
  expect(await screen.findByLabelText('Начална дата')).toHaveValue('2026-01-01');
  expect(screen.getByRole('button', { name: 'Строителство' })).toHaveClass('selected');
  expect(screen.getByLabelText('Вид документ')).toHaveValue('construction_act');
  expect(screen.queryByLabelText('VIN')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Начин на плащане')).not.toBeInTheDocument();
  expect(extractDocument).not.toHaveBeenCalled();
});
