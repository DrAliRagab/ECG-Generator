import { checkSpec } from '../validation/spec.js';

// One entry per editor. Display state and history never own the sample buffers.
export function recordingCache() {
  let key, recording;
  return {
    prepare(input) {
      const spec = checkSpec(input);
      // A seedless request always asks for a new recording. Materialise the
      // seed before dispatch so an edit during generation can reuse it.
      spec.seed ??= Math.floor(Math.random() * 1e9);
      const next = JSON.stringify(spec);
      return { spec, cached:next === key ? recording : undefined };
    },
    store(ecg) {
      key = JSON.stringify(ecg.spec);
      recording = ecg;
    },
  };
}
