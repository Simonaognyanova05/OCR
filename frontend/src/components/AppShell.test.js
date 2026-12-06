import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import AppShell from './AppShell';

// CRA's Jest resolver predates React Router 7's /dom export. Exercise the real
// router through its root exports without that browser-only wrapper.
jest.mock('react-router-dom', () => jest.requireActual('react-router'));

const auth = { user: { email: 'owner@example.com' }, company: { name: 'Company' }, membership: { role: 'owner' } };

test('document categories have separate menu destinations and only the selected destination is active', () => {
  render(
    <MemoryRouter initialEntries={['/documents/construction']}>
      <Routes>
        <Route element={<AppShell auth={auth} health={{ ok: true }} onLogout={jest.fn()} />}>
          <Route path="/documents" element={<p>All documents view</p>} />
          <Route path="/documents/automotive" element={<p>Automotive view</p>} />
          <Route path="/documents/construction" element={<p>Construction view</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
  const construction = screen.getByRole('link', { name: /Строителство/ });
  const automotive = screen.getByRole('link', { name: /Автосервиз/ });
  const allDocuments = screen.getByRole('link', { name: /^Фактури/ });
  expect(construction).toHaveAttribute('href', '/documents/construction');
  expect(construction).toHaveAttribute('aria-current', 'page');
  expect(allDocuments).not.toHaveAttribute('aria-current');
  expect(screen.getByText('Construction view')).toBeInTheDocument();
  fireEvent.click(automotive);
  expect(automotive).toHaveAttribute('aria-current', 'page');
  expect(construction).not.toHaveAttribute('aria-current');
  expect(screen.getByText('Automotive view')).toBeInTheDocument();
  fireEvent.click(allDocuments);
  expect(allDocuments).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('All documents view')).toBeInTheDocument();
});
