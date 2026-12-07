export function mergeAnswers(local, remote) {
  const merged = Object.assign(Object.create(null), local);
  for (const [id, incoming] of Object.entries(remote || {})) {
    if (!incoming || typeof incoming.answers !== 'object' || !incoming.answers) continue;
    const previous = merged[id];
    const answers = Object.assign(Object.create(null), previous?.answers);
    for (const [key, answer] of Object.entries(incoming.answers)) {
      if (!Number.isFinite(answer?.at)) continue;
      const current = answers[key];
      if (!current || answer.at > current.at || (answer.at === current.at && JSON.stringify(answer.value) > JSON.stringify(current.value))) answers[key] = answer;
    }
    const latest = item => Math.max(0, ...Object.values(item?.answers || {}).map(answer => answer?.at || 0));
    const last = latest(incoming) > latest(previous) ? incoming.last : previous?.last;
    merged[id] = { answers, last };
  }
  return merged;
}

export function startSync({ readState, listTests, applyState, applyTests, setStatus }) {
  let running = false;
  let version = 1;
  let acknowledged = 0;
  let timer;

  async function api(path, options) {
    const response = await fetch(`./api/${path}`, { ...options, cache: 'no-store' });
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) throw Error('Синхронизация пока недоступна');
    return response.json();
  }

  async function reconcileTests() {
    const local = listTests();
    const updates = [];
    for (const test of local.values()) {
      if (!test.pendingCloud) continue;
      const { pendingCloud, cloudRevision, ...upload } = test;
      const saved = await api(`tests/${test.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: test.id, ...upload }) });
      const synced = { ...upload, cloudRevision: saved.revision };
      local.set(test.id, synced);
      await applyTests([{ test: synced, previous: test }]);
    }
    const library = await api('tests');
    for (const { id, revision } of library.tests) {
      const previous = local.get(id);
      if (previous?.cloudRevision === revision) continue;
      const loaded = await api(`tests/${id}`);
      updates.push({ test: { ...loaded.test, cloudRevision: loaded.revision }, previous });
    }
    if (updates.length) await applyTests(updates);
  }

  async function run() {
    if (!navigator.onLine) { setStatus('offline'); return; }
    if (running) return;
    running = true;
    const currentVersion = version;
    try {
      const body = currentVersion > acknowledged ? JSON.stringify(readState()) : null;
      const options = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: new Blob([body]).size < 60000 } : undefined;
      const result = await api('progress', options);
      applyState(result.state);
      acknowledged = currentVersion;
      await reconcileTests();
      setStatus(version === currentVersion ? 'synced' : 'queued');
    } catch { setStatus(navigator.onLine ? 'retry' : 'offline'); }
    finally {
      running = false;
      if (version !== currentVersion) wake();
    }
  }

  function wake(delay = 450) {
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }

  addEventListener('online', () => wake(0));
  addEventListener('offline', () => setStatus('offline'));
  addEventListener('focus', () => wake(0));
  document.addEventListener('visibilitychange', () => { if (document.hidden) void run(); else wake(0); });
  setInterval(() => { if (!document.hidden) wake(0); }, 15000);
  wake(0);
  return { schedule() { version += 1; setStatus(navigator.onLine ? 'queued' : 'offline'); wake(); } };
}
