import { BufferGeometry, Float32BufferAttribute, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector2 } from 'three';

const HEAT = {7400:'Kein Wärmeerzeuger',7410:'Wärmepumpe',7411:'Wärmepumpe',7420:'Thermische Solaranlage',7421:'Thermische Solaranlage',7430:'Heizkessel',7431:'Heizkessel',7432:'Heizkessel (nicht kondensierend)',7433:'Heizkessel (nicht kondensierend)',7434:'Heizkessel (kondensierend)',7435:'Heizkessel (kondensierend)',7436:'Ofen',7440:'Wärmekraftkopplung',7441:'Wärmekraftkopplung',7450:'Elektrospeicherheizung',7451:'Elektrospeicherheizung',7452:'Elektrodirektheizung',7460:'Wärmetauscher',7461:'Wärmetauscher',7499:'Anderer Wärmeerzeuger'};
const ENERGY = {7501:'Luft',7510:'Erdwärme',7511:'Erdwärmesonde',7512:'Erdregister',7513:'Wasser',7520:'Gas',7530:'Heizöl',7540:'Holz',7541:'Stückholz',7542:'Pellets',7543:'Holzschnitzel',7550:'Abwärme',7560:'Strom',7570:'Solare Wärme',7580:'Fernwärme',7581:'Fernwärme (Hochtemperatur)',7582:'Fernwärme (Niedertemperatur)',7598:'Unbestimmt',7599:'Andere Energiequelle'};
const GWR = 'https://api3.geo.admin.ch/rest/services/ech/MapServer/';
const GWR_LAYER = 'ch.bfs.gebaeude_wohnungs_register';
const control = (tag, text, className) => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
};
const batchAttribute = mesh => mesh.geometry?.getAttribute('_batchid') ?? mesh.geometry?.getAttribute('_BATCHID');
// Draco quantizes some float-encoded feature IDs (e.g. 7.997802 → 8).
// Snap only near integers, and still require all three face vertices to agree.
function batchId(attr, vertex) {
  if (!attr) return undefined;
  const value = attr.getX(vertex), id = Math.round(value);
  return Number.isSafeInteger(id) && id >= 0 && Math.abs(id - value) <= 0.05 ? id : undefined;
}
const valid = value => value != null && String(value).trim() !== '' && String(value).trim() !== '-';
const label = (table, code) => valid(code) ? table[code] ?? 'Code ' + code : undefined;
const heating = (a, suffix) => [label(HEAT,a['gwaerzh'+suffix]),
  Number(a['genh'+suffix]) === 7500 ? undefined : label(ENERGY,a['genh'+suffix])].filter(Boolean).join(' · ');

export function inspectBuildings(map, getLayer) {
  const panel = control('section', '', 'vm-building-info');
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Gebäudeinformationen');
  const header = control('header');
  const title = control('strong', '3D-Gebäude');
  const closeButton = control('button', '×');
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', 'Gebäudeinformationen schliessen');
  header.append(title, closeButton);
  const body = control('div');
  panel.append(header, body);
  map.getContainer().append(panel);
  const container = map.getContainer(), canvas = map.getCanvas();
  const pointer = new Vector2(), ray = new Raycaster(), cache = new Map();
  const meshIndex = new WeakMap(), hits = [];
  // Rank visible intersections ourselves: the renderer also tracks active but hidden tiles.
  ray.firstHitOnly = false;
  let overlays = [], selection, pending, anchor, hoverFrame, hoverPoint;
  let hoverX, hoverY, lastHover = 0, layoutFrame, hoverHit, clickRetry;
  function queuePlace() {
    if (layoutFrame) return;
    layoutFrame=requestAnimationFrame(() => { layoutFrame=undefined; placePanel(); });
  }

  function placePanel() {
    if (panel.hidden || !anchor) return;
    const rect = container.getBoundingClientRect();
    const margin = 10, gap = 16, w = panel.offsetWidth, h = panel.offsetHeight;
    const clamp = (v, upper) => Math.max(margin, Math.min(v, upper - margin));
    const blocks = [...(container.closest('#compare-root') ?? container)
      .querySelectorAll('.maplibregl-ctrl, button, [role="button"], input')]
      .filter(el => !panel.contains(el) && el.getClientRects().length && getComputedStyle(el).visibility === 'visible')
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width && r.height && r.right > rect.left && r.left < rect.right && r.bottom > rect.top && r.top < rect.bottom);
    const options = [
      [anchor.x + gap, anchor.y - h - gap], [anchor.x - w - gap, anchor.y - h - gap],
      [anchor.x + gap, anchor.y + gap], [anchor.x - w - gap, anchor.y + gap],
      [anchor.x + gap, anchor.y - h / 2], [anchor.x - w - gap, anchor.y - h / 2],
      [rect.width / 2 - w / 2, rect.height - h - margin - 30],
      [rect.width / 2 - w / 2, margin + 42],
      [margin, rect.height - h - margin - 30]
    ];
    let best, low = Infinity;
    for (const [x,y] of options) {
      const px = clamp(x,rect.width - w), py = clamp(y,rect.height - h);
      let score = Math.hypot(px-x,py-y) + 0.04*Math.hypot(px + w/2-anchor.x,py + h/2-anchor.y);
      if (px - 4 < anchor.x && px+w+4 > anchor.x && py-4 < anchor.y && py+h+4 > anchor.y) score += 4000;
      for (const b of blocks) {
        const wx = Math.min(rect.left+px+w,b.right+5) - Math.max(rect.left+px,b.left-5);
        const hy = Math.min(rect.top+py+h,b.bottom+5) - Math.max(rect.top+py,b.top-5);
        if (wx>0 && hy>0) score += 10000 + wx*hy;
      }
      if (score < low) { low=score; best=[px,py]; }
    }
    if (best) { panel.style.left = best[0]+'px'; panel.style.top = best[1]+'px'; panel.classList.add('vm-building-placed'); }
  }
  const layout = new ResizeObserver(queuePlace);
  layout.observe(panel);
  layout.observe(container);
  container.addEventListener('change',queuePlace);
  const material = new MeshBasicMaterial({color:0x00c5ab, transparent:true, opacity:0.65,
    depthWrite:false, side:DoubleSide, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-3});

  function cancelClickRetry() {
    if (!clickRetry) return;
    map.off('render',clickRetry);
    clickRetry = undefined;
  }
  function clear() {
    cancelClickRetry();
    pending?.abort();
    pending = undefined;
    selection = undefined;
    for (const {mesh,own} of overlays) { mesh.removeFromParent(); if (own) mesh.geometry.dispose(); }
    overlays = [];
    panel.hidden = true;
    panel.classList.remove('vm-building-placed');
    map.triggerRepaint();
  }
  function list(parent, rows) {
    const dl = control('dl');
    for (const [name, value] of rows) if (valid(value)) {
      dl.append(control('dt', name), control('dd', String(value)));
    }
    if (dl.childElementCount) parent.append(dl);
  }
  function display(info, gwr, message) {
    const a = gwr?.building;
    title.textContent = gwr?.address ?? '3D-Gebäude';
    body.replaceChildren();
    list(body, [
      ['EGID', info.egid],
      ['Wohnungen', a?.ganzwhg],
      ['Heizung', a && heating(a,1)]
    ]);
    if (message) {
      const status = control('p', message);
      status.setAttribute('role','status');
      body.append(status);
    }
    if (gwr?.featureId) {
      const link = control('a','Weitere Details im GWR','vm-building-details');
      link.href = GWR + GWR_LAYER + '/' + encodeURIComponent(gwr.featureId) + '/extendedHtmlPopup?lang=de';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      body.append(link);
    }
    panel.hidden = false;
    queuePlace();
  }
  function rootOf(object, roots) {
    while (object && !roots.has(object)) object = object.parent;
    return object;
  }
  function identify(hit, root, metadata = true) {
    if (!hit.face || hit.object.userData.vmSelection) return null;
    const attr = batchAttribute(hit.object);
    const batch = batchId(attr,hit.face.a);
    if (batch === undefined || batch !== batchId(attr,hit.face.b) || batch !== batchId(attr,hit.face.c)) return null;
    if (!metadata) return true;
    let data;
    try { data = root.batchTable?.getDataFromId(batch); } catch { /* The face can still be marked. */ }
    data ??= {};
    const value = String(data.EGID ?? data.egid ?? '').trim();
    return {root, batch, info:{...data, egid:/^[1-9]\d{0,11}$/.test(value) ? value : undefined}};
  }
  function indexTile(root) {
    let index = meshIndex.get(root);
    if (index) return index;
    index = new Map();
    root.traverse(mesh => {
      if (!mesh.isMesh || mesh.userData.vmSelection) return;
      const attr = batchAttribute(mesh);
      if (!attr?.count) return;
      const ids = new Set();
      for (let v=0; v<attr.count; v++) ids.add(batchId(attr,v));
      for (const id of ids) {
        if (id === undefined) continue;
        if (!index.has(id)) index.set(id,[]);
        index.get(id).push({mesh, all:ids.size===1});
      }
    });
    meshIndex.set(root,index);
    return index;
  }

  function mark({root,batch}) {
    for (const {mesh,all} of indexTile(root).get(batch) ?? []) {
      const source = mesh.geometry;
      let geometry = source;
      if (!all) {
        const attr = batchAttribute(mesh), pos = source.getAttribute('position'), idx = source.index;
        const triangles = [], coords = [], remap = new Map();
        const copyVertex = v => {
          if (!remap.has(v)) {
            remap.set(v,coords.length/3);
            coords.push(pos.getX(v),pos.getY(v),pos.getZ(v));
          }
          return remap.get(v);
        };
        for (let i=0, n=idx?.count ?? pos.count; i+2<n; i+=3) {
          const a=idx?.getX(i) ?? i, b=idx?.getX(i+1) ?? i+1, c=idx?.getX(i+2) ?? i+2;
          if (batchId(attr,a)===batch && batchId(attr,b)===batch && batchId(attr,c)===batch) triangles.push(copyVertex(a),copyVertex(b),copyVertex(c));
        }
        if (!triangles.length) continue;
        geometry = new BufferGeometry();
        geometry.setAttribute('position',new Float32BufferAttribute(coords,3));
        geometry.setIndex(triangles);
      }
      const overlay = new Mesh(geometry,material);
      overlay.userData.vmSelection = true;
      overlay.raycast = () => {};
      overlay.renderOrder = 15;
      overlay.frustumCulled = false;
      mesh.add(overlay);
      overlay.updateWorldMatrix(true,false);
      overlays.push({mesh:overlay,own:!all});
    }
    map.triggerRepaint();
  }
  async function open(found) {
    clear();
    selection = found;
    mark(found);
    const {info} = found;
    if (!info.egid) { display(info,null,'Keine EGID im 3D-Modell vorhanden.'); return; }
    if (cache.has(info.egid)) { const data = cache.get(info.egid); display(info,data,data ? '' : 'Kein GWR-Eintrag gefunden.'); return; }
    display(info,null,'GWR-Daten werden geladen …');
    const controller = new AbortController();
    pending = controller;
    try {
      const params = new URLSearchParams({layer:GWR_LAYER,
        searchField:'egid',searchText:info.egid,contains:'false',returnGeometry:'false'});
      const response = await fetch(GWR + 'find?' + params, {signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
      if (!response.ok) throw new Error('GWR HTTP ' + response.status);
      const json = await response.json();
      if (!Array.isArray(json.results)) throw new Error('Ungültige GWR-Antwort');
      const results = json.results.filter(r=>String(r.attributes?.egid) === info.egid);
      const idOf = r => {
        const id = String(r.featureId ?? r.id ?? '');
        return id.startsWith(info.egid + '_') && /^\d+_\d+$/.test(id) ? id : undefined;
      };
      const record = results.find(r=>Number(r.attributes.doffadr) === 1 && idOf(r))
        ?? results.find(r=>idOf(r)) ?? results[0];
      const normalized = record ? {building:record.attributes,
        address:valid(record.attributes.strname_deinr) ? record.attributes.strname_deinr : undefined,
        featureId:idOf(record)} : null;
      if (selection !== found || controller.signal.aborted) return;
      if (cache.size >= 100) cache.delete(cache.keys().next().value);
      cache.set(info.egid,normalized);
      display(info,normalized,normalized ? '' : 'Kein GWR-Eintrag gefunden.');
    } catch (error) {
      if (selection === found && !controller.signal.aborted) display(info,null,'GWR-Daten gerade nicht verfügbar.');
    }
  }
  function pick(point, exact = false) {
    const entry = getLayer();
    const camera = entry?.layer?.three?.getCamera();
    const roots = entry?.visible;
    if (!camera || !roots?.size || !canvas.clientWidth || !canvas.clientHeight) return null;
    pointer.set(2*point.x/canvas.clientWidth-1,1-2*point.y/canvas.clientHeight);
    ray.setFromCamera(pointer,camera);
    const nearestVisible = () => {
      let nearest, root;
      for (const hit of hits) {
        if (hit.object.userData.vmSelection || (nearest && nearest.distance <= hit.distance)) continue;
        const candidate = rootOf(hit.object,roots);
        if (candidate) { nearest=hit; root=candidate; }
      }
      return nearest ? {hit:nearest,root} : null;
    };
    hits.length = 0;
    if (entry.group) entry.group.raycast(ray,hits);
    else ray.intersectObjects([...roots],true,hits);
    let result = nearestVisible();
    if (exact && entry.group && (!result || !identify(result.hit,result.root,false))) {
      // During tile refinement, the acceleration tree can omit a still-rendered model.
      // Only on click, fall back to the actual visible scenes.
      hits.length = 0;
      ray.intersectObjects([...roots],true,hits);
      result = nearestVisible();
    }
    return result && identify(result.hit,result.root,false) ? result : null;
  }
  function resetCursor() {
    if (hoverFrame) cancelAnimationFrame(hoverFrame);
    hoverFrame = hoverPoint = undefined;
    hoverX = hoverY = hoverHit = undefined;
    canvas.classList.remove('vm-can-select-building');
  }
  function hover(event) {
    if (event.pointerType !== 'mouse' || event.buttons || map.isMoving?.()) return resetCursor();
    const box=canvas.getBoundingClientRect();
    hoverPoint = {x:event.clientX-box.left,y:event.clientY-box.top};
    if (hoverFrame) return;
    function update(time) {
      hoverFrame=undefined;
      if (!hoverPoint) return;
      if (time-lastHover < 45) { hoverFrame=requestAnimationFrame(update); return; }
      const {x,y}=hoverPoint;
      if (x === hoverX && y === hoverY) return;
      hoverX=x; hoverY=y; lastHover=time;
      hoverHit=pick(hoverPoint);
      canvas.classList.toggle('vm-can-select-building',Boolean(hoverHit));
    }
    hoverFrame=requestAnimationFrame(update);
  }
  function select(point, allowHover) {
    const cached = allowHover && hoverHit && !map.isMoving?.() && getLayer()?.visible?.has(hoverHit.root)
      && Math.abs(point.x-hoverX) < 0.75 && Math.abs(point.y-hoverY) < 0.75;
    const result = cached ? hoverHit : pick(point,true);
    const found = result && identify(result.hit,result.root);
    if (!found) return false;
    anchor = {x:point.x,y:point.y};
    if (selection?.root === found.root && selection.batch === found.batch) {
      queuePlace();
      map.triggerRepaint();
    } else void open(found);
    return true;
  }
  function click(event) {
    if (event.originalEvent?.defaultPrevented || panel.contains(event.originalEvent?.target)) return;
    cancelClickRetry();
    if (select(event.point,true)) return;
    clear();
    if (!getLayer()) return;
    // A queued camera/tile update can finish just after the pointer event.
    // Retry at that frame once, without waiting for a map movement or GWR.
    const point = {x:event.point.x,y:event.point.y};
    clickRetry = () => {
      cancelClickRetry();
      if (!map.isMoving?.()) select(point,false);
    };
    map.on('render',clickRetry);
    map.triggerRepaint();
  }
  function onMoveStart() {
    cancelClickRetry();
    resetCursor();
  }
  function pointerDown(event) {
    if (event.pointerType !== 'mouse') resetCursor();
  }
  const escape = event => { if (event.key === 'Escape' && selection) clear(); };
  closeButton.addEventListener('click',clear);
  panel.addEventListener('keydown',escape);
  canvas.addEventListener('keydown',escape);
  canvas.addEventListener('pointermove',hover,{passive:true});
  canvas.addEventListener('pointerleave',resetCursor);
  canvas.addEventListener('pointerdown',pointerDown);
  map.on('movestart',onMoveStart);
  map.on('resize',onMoveStart);
  map.on('click',click);
  return {
    clear() { clear(); resetCursor(); },
    showRoot() { hoverHit=undefined; hoverX=hoverY=undefined; },
    hideRoot(root) { if (selection?.root === root) clear(); resetCursor(); },
    destroy() {
      clear();
      map.off('click',click);
      resetCursor();
      canvas.removeEventListener('keydown',escape);
      canvas.removeEventListener('pointermove',hover);
      canvas.removeEventListener('pointerleave',resetCursor);
      canvas.removeEventListener('pointerdown',pointerDown);
      map.off('movestart',onMoveStart);
      map.off('resize',onMoveStart);
      layout.disconnect();
      if (layoutFrame) cancelAnimationFrame(layoutFrame);
      container.removeEventListener('change',queuePlace);
      material.dispose();
      panel.remove();
    }
  };
}
