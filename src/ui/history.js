// A checkpoint contains only JSON data, never signal buffers or DOM nodes.
export function editorHistory() {
  const entries = [];
  let index = -1;
  return {
    get canUndo() { return index>0; },
    get canRedo() { return index+1<entries.length; },
    record(snapshot) {
      const text = JSON.stringify(snapshot);
      if (text===entries[index]) return;
      entries.splice(index+1,entries.length,text);
      if (entries.length>51) entries.shift();
      index = entries.length-1;
    },
    move(delta) {
      const next = index+delta;
      if (!entries[next]) return null;
      index = next;
      return JSON.parse(entries[index]);
    },
  };
}

const isGroup = value => value !== null && typeof value==='object' && !Array.isArray(value);

// Arrays represent ordered rules or segments. Restore each list atomically.
export function editedKeys(base, current, prefix='') {
  const changed = [];
  for (const key of new Set([...Object.keys(base),...Object.keys(current)])) {
    const a = base[key], b = current[key], path = prefix+key;
    if (JSON.stringify(a)===JSON.stringify(b)) continue;
    if ((isGroup(a) || a===undefined) && (isGroup(b) || b===undefined)) {
      changed.push(...editedKeys(a || {},b || {},path+'.'));
    } else changed.push(path);
  }
  return changed;
}

export function resetKey(base,current,path) {
  const [key,...rest] = path.split('.');
  const copy = {...current};
  if (rest.length) {
    const child = resetKey(base?.[key],current?.[key],rest.join('.'));
    if (Object.keys(child).length || base?.[key]) copy[key] = child;
    else delete copy[key];
  } else if (base && Object.hasOwn(base,key)) copy[key] = base[key];
  else delete copy[key];
  return copy;
}

export function saveCase(items,name,caseData) {
  const label = name.trim();
  if (!label || label.length>64) throw new Error('Enter a name of 1–64 characters.');
  if (items.some(item=>item.name.toLowerCase()===label.toLowerCase())) throw new Error('That name is taken. Choose another name.');
  return [{name:label,caseData},...items];
}
