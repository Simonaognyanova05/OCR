import { useEffect, useState } from 'react';
import { getHealth } from '../services/healthService';

export function useHealth() {
  const [health, setHealth] = useState(null);

  useEffect(() => {
    let active = true;
    let pending = false;

    async function refreshHealth() {
      if (pending) return;
      pending = true;

      try {
        const result = await getHealth();
        if (active) setHealth(result);
      } catch (_error) {
        if (active) setHealth({ ok: false });
      } finally {
        pending = false;
      }
    }

    refreshHealth();
    const interval = window.setInterval(refreshHealth, 15000);
    window.addEventListener('focus', refreshHealth);
    window.addEventListener('online', refreshHealth);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshHealth);
      window.removeEventListener('online', refreshHealth);
    };
  }, []);

  return health;
}
