// Shared, opt-in completion count. No names, scores, device identifiers or word lists leave the device.
const GameCounter = (() => {
  const projectId = "synonymspelet"; // Separate Spark project; no player credentials.
  const consentKey = 'synonymspelet.counterConsent.v1';
  const queueKey = 'synonymspelet.counterPending.v1';
  const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);
  let running = null, controller = null;
  const available = () => /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId);
  const optedIn = () => {
    try { return available() && localStorage.getItem(consentKey) === 'yes'; } catch { return false; }
  };
  function pending() {
    try { const ids = JSON.parse(localStorage.getItem(queueKey) || '[]'); return Array.isArray(ids) ? [...new Set(ids.filter(validId))] : []; }
    catch { return []; }
  }
  function save(ids) { localStorage.setItem(queueKey, JSON.stringify(ids)); }
  function setOptIn(yes) {
    try {
      localStorage.setItem(consentKey, yes ? 'yes' : 'no');
      if (!yes) { controller?.abort(); localStorage.removeItem(queueKey); }
      else void flush();
    } catch {}
  }
  async function send(id) {
    controller = new AbortController();
    const timeout = setTimeout(() => controller?.abort(), 8000);
    try {
      const root = 'projects/' + projectId + '/databases/(default)/documents';
      const endpoint = 'https://firestore.googleapis.com/v1/' + root + ':commit';
      const response = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({writes:[{update:{name:root + '/completedGames/' + id.toLowerCase(), fields:{completed:{booleanValue:true}}}, currentDocument:{exists:false}}]}),
        credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal});
      if (response.ok) return true;
      if (response.status === 409) {
        const error = await response.json().catch(() => null);
        return error?.error?.status === 'ALREADY_EXISTS';
      }
      return false;
    } catch { return false; }
    finally { clearTimeout(timeout); controller = null; }
  }
  async function drain() {
    for (const id of pending().slice(0, 30)) {
      if (!optedIn() || !await send(id)) break;
      if (optedIn()) save(pending().filter(x => x !== id));
    }
  }
  function flush() {
    if (!optedIn() || running || navigator.onLine === false) return running || Promise.resolve();
    running = Promise.resolve().then(() => navigator.locks ? navigator.locks.request(queueKey, drain) : drain())
      .catch(() => {}).finally(() => { running = null; });
    return running;
  }
  function completed(id) {
    if (!optedIn() || !validId(id)) return;
    try {
      save([...new Set([...pending(), id])]);
      void flush();
    } catch {}
  }
  window.addEventListener('online', flush);
  return {available, optedIn, setOptIn, completed, flush};
})();
