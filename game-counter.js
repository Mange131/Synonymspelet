// Aggregate completed-game count. No person, device, game-history or persistent reporting ID is sent.
const GameCounter = (() => {
  const projectId = "synonymspelet";
  // A prior explicit refusal remains respected. Do not retain or transmit the old pending queue.
  try { localStorage.removeItem('synonymspelet.counterPending.v1'); } catch {}
  const available = () => /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId);
  function allowed() {
    try {
      return available() && navigator.onLine !== false && navigator.globalPrivacyControl !== true
        && navigator.doNotTrack !== '1' && localStorage.getItem('synonymspelet.counterConsent.v1') !== 'no';
    } catch { return false; }
  }
  async function send(id) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const root = 'projects/' + projectId + '/databases/(default)/documents';
      const endpoint = 'https://firestore.googleapis.com/v1/' + root + ':commit';
      const response = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({writes:[{update:{name:root + '/completedGames/' + id, fields:{completed:{booleanValue:true}}}, currentDocument:{exists:false}}]}),
        credentials:'omit', referrerPolicy:'no-referrer', keepalive:true, signal:controller.signal});
      if (response.ok) return;
      if (response.status === 409) return; // A duplicate marker cannot add a second document.
    } catch { /* Reporting failure must never interfere with a game. */ }
    finally { clearTimeout(timeout); }
  }
  function completed() {
    if (!allowed()) return;
    try {
      // Independent ephemeral randomness: never send the local game's statsId.
      const id = crypto.randomUUID().toLowerCase();
      void send(id);
    } catch {}
  }
  return {completed};
})();
