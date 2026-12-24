// Include resolved recording defaults so the exported case can be replayed.
export function recordingJSON(ecg, spec) {
  return JSON.stringify({ ...spec, seed: ecg.seed, duration: ecg.duration, fs: ecg.fs }, null, 2);
}
