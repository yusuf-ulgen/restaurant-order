// Dört demo ekranının ortak verisi bu adresin (order.) deposundadır. Yalnızca kardeş alt adlardan gelen isteğe yanıt verilir.
(() => {
  const KEY = 'ro_demo_state';
  const [, base] = /^order\.(.+)$/.exec(location.hostname) || [];
  if (!base || window.parent === window) return;

  const allowed = ['ops', 'admin', 'platform'].map((name) => `${location.protocol}//${name}.${base}${location.port ? `:${location.port}` : ''}`);
  const revision = (text) => (text ? Number(text.slice(0, text.indexOf('|'))) || 0 : 0);

  window.addEventListener('message', ({ origin, source, data }) => {
    if (!allowed.includes(origin) || source !== window.parent || !data) return;
    let value = null;
    if (data.type === 'get') value = localStorage.getItem(KEY);
    else if (data.type === 'swap' && typeof data.value === 'string') {
      value = revision(localStorage.getItem(KEY)) === data.expected;
      if (value) localStorage.setItem(KEY, data.value);
    } else return;
    source.postMessage({ type: 'result', call: data.call, value }, origin);
  });

  const tell = (type) => allowed.forEach((origin) => window.parent.postMessage({ type }, origin));
  window.addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) tell('changed');
  });
  tell('ready');
})();
