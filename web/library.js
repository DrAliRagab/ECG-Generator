import { PRESETS, generateECG } from '../src/index.js';
import { localList, rememberPreset, libraryPage, thumbnailPath } from '../src/ui-library.js';
import { toolText } from './tools.js';

export function setupLibrary(search, choose) {
  const get = id=>document.getElementById(id);
  const dialog = get('library'), grid = get('libraryGrid'), query = get('librarySearch');
  const category = get('libraryCategory'), scope = get('libraryScope');
  const ids = new Set(PRESETS.map(p=>p.id));
  const list = key=>localList(`ecg.${key}`,id=>ids.has(id),()=>localStorage);
  const favourites = list('favourites'), recent = list('recent');
  const thumbnails = new Map();
  for (const c of new Set(PRESETS.map(p=>p.category))) category.add(new Option(c,c));
  let page = 0;
  function favouriteButton(button,id) {
    const active = favourites.items.includes(id);
    button.setAttribute('aria-pressed',String(active));
    button.textContent = active ? '★' : '☆';
  }
  function draw() {
    const candidates = query.value.trim() ? search(query.value,PRESETS.length) : PRESETS;
    const only = scope.value==='Recent' ? recent.items : scope.value==='Favourites' ? favourites.items : null;
    const {entries,count,pages,index} = libraryPage(candidates,only,category.value,page);
    page = index;
    get('libraryPrev').disabled = !index;
    get('libraryNext').disabled = index+1===pages;
    get('libraryStatus').textContent = count ? `${count} presets · ${index+1} / ${pages}` : 'No matches. Try another filter or mark a favourite with the star.';
    get('libraryStorage').hidden = favourites.persistent && recent.persistent;
    grid.replaceChildren();
    for (const preset of entries) {
      const card = document.createElement('div');
      const {id,name} = preset;
      if (!thumbnails.has(id)) {
        const e = generateECG({...preset.spec,fs:250,seed:7,duration:4});
        thumbnails.set(id,thumbnailPath(e.leads.II));
      }
      card.innerHTML = `<button class="caseChoice" data-id="${id}"><span class="caseCategory">${toolText(preset.category)}</span>
        <strong>${toolText(name)}</strong><svg aria-hidden="true" viewBox="0 0 240 64"><path fill="none" stroke="currentColor" stroke-width="1.2" d="${thumbnails.get(id)}"/></svg></button>
        <button class="star" aria-label="Favourite: ${toolText(name)}"></button>`;
      const star = card.lastElementChild;
      favouriteButton(star,id);
      star.onclick = () => {
        favourites.replace(favourites.items.includes(id) ? favourites.items.filter(x=>x!==id) : [id,...favourites.items]);
        get('libraryStorage').hidden = favourites.persistent && recent.persistent;
        if (scope.value==='Favourites') {
          draw();
          (grid.querySelector('.star') || scope).focus();
        } else favouriteButton(star,id);
      };
      card.firstElementChild.onclick = () => { dialog.close(); choose(id); };
      grid.append(card);
    }
  }
  function reset() { page=0; draw(); }
  category.onchange = scope.onchange = reset;
  query.oninput = reset;
  get('libraryPrev').onclick = () => { page--; draw(); };
  get('libraryNext').onclick = () => { page++; draw(); };
  get('openLibrary').onclick = () => {
    draw(); dialog.showModal();
    if (!matchMedia('(pointer:coarse)').matches) query.focus();
  };
  get('closeLibrary').onclick = () => dialog.close();
  return id=>recent.replace(rememberPreset(recent.items,id));
}
