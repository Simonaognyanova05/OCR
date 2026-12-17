import { act, renderHook } from '@testing-library/react';
import { getHealth } from '../services/healthService';
import { useHealth } from './useHealth';

jest.mock('../services/healthService');

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

test('keeps the initial state unknown until the first health response arrives', async () => {
  let resolve;
  getHealth.mockReturnValue(new Promise((done) => { resolve = done; }));
  const { result } = renderHook(() => useHealth());

  expect(result.current).toBeNull();
  await act(async () => { resolve({ ok: true, model: 'test-model' }); });
  expect(result.current).toEqual({ ok: true, model: 'test-model' });
});

test('recovers automatically when the backend starts after the initial failed check', async () => {
  getHealth.mockRejectedValueOnce(new Error('Connection refused'))
    .mockResolvedValue({ ok: true });
  const { result } = renderHook(() => useHealth());
  await act(async () => {});
  expect(result.current).toEqual({ ok: false });

  await act(async () => { jest.advanceTimersByTime(15000); });
  expect(result.current).toEqual({ ok: true });
});

test('refreshes on focus and when the browser reconnects', async () => {
  getHealth.mockResolvedValueOnce({ ok: true })
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValueOnce({ ok: true });
  const { result } = renderHook(() => useHealth());
  await act(async () => {});

  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(result.current).toEqual({ ok: false });
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(result.current).toEqual({ ok: true });
});

test('does not overlap pending requests and removes retries on unmount', async () => {
  let resolve;
  getHealth.mockReturnValue(new Promise((done) => { resolve = done; }));
  const { unmount } = renderHook(() => useHealth());
  await act(async () => {
    jest.advanceTimersByTime(30000);
    window.dispatchEvent(new Event('focus'));
  });
  expect(getHealth).toHaveBeenCalledTimes(1);

  unmount();
  await act(async () => {
    resolve({ ok: true });
    jest.advanceTimersByTime(30000);
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
  });
  expect(getHealth).toHaveBeenCalledTimes(1);
});
