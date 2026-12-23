// Only store identifiers for catalogue entries. Keep a session copy when
// local storage is unavailable (some browsers restrict storage on file://).
export function localList(key, valid, storage) {
  let items = [], persistent = true;
  try {
    const stored = JSON.parse(storage().getItem(key));
    if (Array.isArray(stored)) items = stored.filter(valid);
  } catch { persistent = false; }
  return {
    get items() { return items; },
    get persistent() { return persistent; },
    replace(next) {
      items = next;
      try { storage().setItem(key,JSON.stringify(items)); persistent = true; }
      catch { persistent = false; }
    },
  };
}

export function rememberPreset(ids,id) {
  return [id,...ids.filter(other=>other!==id)].slice(0,20);
}

export function libraryPage(presets, ids, category, page) {
  const byId = new Map(presets.map(p=>[p.id,p]));
  const ordered = ids ? ids.map(id=>byId.get(id)).filter(Boolean) : presets;
  const filtered = ordered.filter(p=>!category || p.category===category);
  const count = filtered.length;
  const pages = Math.max(1,Math.ceil(count/12));
  const index = Math.max(0,Math.min(page,pages-1));
  return { count, pages, index, entries:filtered.slice(index*12,index*12+12) };
}

// Keep both extrema of each bucket so narrow deflections survive downsampling.
export function thumbnailPath(samples) {
  let path = '';
  const y = v => Math.round(32-Math.max(-30,Math.min(30,v*18)));
  for (let x=0;x<240;x++) {
    const start = Math.floor(x*samples.length/240), end = Math.floor((x+1)*samples.length/240);
    let lo = start, hi = start;
    for (let i=start+1;i<end;i++) {
      if (samples[i]<samples[lo]) lo=i;
      if (samples[i]>samples[hi]) hi=i;
    }
    path += `${x?'L':'M'}${x} ${y(samples[Math.min(lo,hi)])}`;
    if (lo!==hi) path += `V${y(samples[Math.max(lo,hi)])}`;
  }
  return path;
}
