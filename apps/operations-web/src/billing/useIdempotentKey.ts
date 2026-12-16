import { useCallback, useRef } from 'react';

/**
 * Aynı içerikli istek yeniden denenirse aynı anahtarı verir; böylece yanıtı kaybolan bir ödeme iki kez kaydedilmez.
 * Başarıdan sonra `reset` çağrılmalıdır: bilerek tekrarlanan aynı tutar yeni bir ödemedir.
 */
export function useIdempotentKey() {
  const current = useRef<{ payload: string; key: string } | null>(null);
  const keyFor = useCallback((request: unknown) => {
    const payload = JSON.stringify(request);
    if (current.current?.payload !== payload) current.current = { payload, key: crypto.randomUUID() };
    return current.current.key;
  }, []);
  const reset = useCallback(() => {
    current.current = null;
  }, []);
  return { keyFor, reset };
}
