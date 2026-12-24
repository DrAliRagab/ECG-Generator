import { generateECG } from '../engine/generator.js';

export function simulateMessage(spec, send) {
  try {
    const ecg = generateECG(spec);
    send({ ecg }, [...new Set(Object.values(ecg.leads).map(a=>a.buffer))]);
  } catch (err) {
    send({ error:err.message });
  }
}

// Only one simulation can be in flight. A display edit can reattach to it;
// a different signal terminates it instead of queuing behind a long recording.
export function simulationRunner(createWorker, accept, fail) {
  let worker, pending, blocked = false, wanted = false;
  function stop() {
    worker.terminate();
    worker = pending = undefined;
  }
  function receive({ecg,error}) {
    pending = undefined;
    if (!wanted) return;
    if (error) fail(new Error(error));
    else accept(ecg);
  }
  function fallback() {
    const spec = pending;
    if (worker) stop();
    blocked = true;
    if (wanted && spec) simulateMessage(spec,receive);
  }
  return {
    invalidate() { wanted = false; },
    run(spec) {
      wanted = true;
      if (pending) {
        if (JSON.stringify(pending) === JSON.stringify(spec)) return;
        stop();
      }
      pending = spec;
      if (blocked) return fallback();
      try {
        if (!worker) {
          const instance = worker = createWorker();
          instance.onmessage = ({data})=>{ if (worker === instance) receive(data); };
          instance.onerror = instance.onmessageerror = ()=>{ if (worker === instance) fallback(); };
        }
        worker.postMessage(spec);
      } catch { fallback(); }
    },
  };
}
