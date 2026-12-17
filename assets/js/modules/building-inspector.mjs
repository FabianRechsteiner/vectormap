import { BufferGeometry, Float32BufferAttribute, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector2, Vector3 } from 'three';

const HEAT = {7400:'Kein Wärmeerzeuger',7410:'Wärmepumpe',7411:'Wärmepumpe',7420:'Thermische Solaranlage',7421:'Thermische Solaranlage',7430:'Heizkessel',7431:'Heizkessel',7432:'Heizkessel (nicht kondensierend)',7433:'Heizkessel (nicht kondensierend)',7434:'Heizkessel (kondensierend)',7435:'Heizkessel (kondensierend)',7436:'Ofen',7440:'Wärmekraftkopplung',7441:'Wärmekraftkopplung',7450:'Elektrospeicherheizung',7451:'Elektrospeicherheizung',7452:'Elektrodirektheizung',7460:'Wärmetauscher',7461:'Wärmetauscher',7499:'Anderer Wärmeerzeuger'};
const ENERGY = {7501:'Luft',7510:'Erdwärme',7511:'Erdwärmesonde',7512:'Erdregister',7513:'Wasser',7520:'Gas',7530:'Heizöl',7540:'Holz',7541:'Stückholz',7542:'Pellets',7543:'Holzschnitzel',7550:'Abwärme',7560:'Strom',7570:'Solare Wärme',7580:'Fernwärme',7581:'Fernwärme (Hochtemperatur)',7582:'Fernwärme (Niedertemperatur)',7598:'Unbestimmt',7599:'Andere Energiequelle'};
const GWR = 'https://api3.geo.admin.ch/rest/services/ech/MapServer/';
const GWR_LAYER = 'ch.bfs.gebaeude_wohnungs_register';
const HOLD_MS = 480, HOLD_SLOP = 10;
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
const heightFormat = new Intl.NumberFormat('de-CH', {maximumFractionDigits:2});
function buildingHeight(value) {
  const metres = typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value;
  return Number.isFinite(metres) && metres > 0 ? heightFormat.format(metres) + ' m' : 'Nicht verfügbar';
}
const label = (table, code) => valid(code) ? table[code] ?? 'Code ' + code : undefined;
const heating = (a, suffix) => [label(HEAT,a['gwaerzh'+suffix]),
  Number(a['genh'+suffix]) === 7500 ? undefined : label(ENERGY,a['genh'+suffix])].filter(Boolean).join(' · ');

const uuid = value => {
  const id = String(value ?? '').trim().replace(/^\{(.+)\}$/, '$1').toLowerCase();
  return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ? id : null;
};
const gmlId = value => typeof value === 'string' && /^[\w.:-]{1,120}$/.test(value) ? 'gml:' + value : null;
const featureId = data => uuid(data.UUID) ?? gmlId(data['gml:id']);

export function inspectBuildings(map, getLayer, onSelection = () => {}) {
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
  const projected = new Vector3();
  let overlays = [], selection, pending, anchor, hoverFrame, hoverPoint, restoreId;
  let lastPosition;
  let hoverX, hoverY, lastHover = 0, layoutFrame, hoverHit, clickRetry;
  const touchPointers = new Set();
  let hold, recentTouch;
  function queuePlace() {
    if (layoutFrame) return;
    layoutFrame=requestAnimationFrame(() => { layoutFrame=undefined; placePanel(); });
  }

  function buildingScreenBounds() {
    const camera = getLayer()?.layer?.three?.getCamera();
    if (!camera || !canvas.clientWidth || !canvas.clientHeight) return;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const {mesh, corners} of overlays) {
      for (const corner of corners) {
        projected.copy(corner).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        if (projected.z >= 0) continue;
        projected.applyMatrix4(camera.projectionMatrix);
        if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y) ||
            !(projected.z >= -1 && projected.z <= 1)) continue;
        left = Math.min(left, projected.x);
        right = Math.max(right, projected.x);
        top = Math.min(top, -projected.y);
        bottom = Math.max(bottom, -projected.y);
      }
    }
    if (left > 1 || right < -1 || top > 1 || bottom < -1) return;
    const offsetX = canvas.offsetLeft, offsetY = canvas.offsetTop;
    return {
      x: offsetX + (Math.max(-1,left) + Math.min(1,right) + 2) * canvas.clientWidth / 4,
      y: offsetY + Math.max(0,(top + 1) * canvas.clientHeight / 2),
      bottom: offsetY + (bottom + 1) * canvas.clientHeight / 2
    };
  }

  function followBuilding() {
    if (panel.hidden || !anchor) return;
    const point = buildingScreenBounds();
    if (!point) {
      lastPosition = undefined;
      panel.classList.remove('vm-building-placed');
      return;
    }
    if (lastPosition && Math.abs(point.x-lastPosition.x) < 0.5 &&
        Math.abs(point.y-lastPosition.y) < 0.5 && Math.abs(point.bottom-lastPosition.bottom) < 0.5) return;
    placePanel(point);
  }

  function placePanel(point = buildingScreenBounds()) {
    if (panel.hidden || !anchor || !point) {
      panel.classList.remove('vm-building-placed');
      lastPosition = undefined;
      return;
    }
    lastPosition = point;
    panel.classList.remove('vm-building-mobile');
    const rect = container.getBoundingClientRect();
    const above = point.y - panel.offsetHeight - 10;
    if (anchor.mobile && above < 10) {
      panel.classList.add('vm-building-mobile');
      panel.style.removeProperty('left');
      panel.style.removeProperty('top');
      // Keep attribution, logos and other controls already at the foot of the map accessible.
      const width = panel.offsetWidth;
      const start = rect.left + (rect.width - width) / 2, end = start + width;
      let inset = 10;
      for (const el of container.querySelectorAll('.maplibregl-ctrl-bottom-left > *, .maplibregl-ctrl-bottom-right > *')) {
        if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
        const b = el.getBoundingClientRect();
        if (b.width && b.height && b.right > start && b.left < end && b.bottom > rect.top) {
          inset = Math.max(inset,rect.bottom - b.top + 8);
        }
      }
      panel.style.setProperty('--vm-building-bottom',inset+'px');
      panel.classList.add('vm-building-placed');
      return;
    }
    const margin = 10, gap = 16, w = panel.offsetWidth, h = panel.offsetHeight;
    const clamp = (v, upper) => Math.max(margin, Math.min(v, upper - margin));
    const blocks = [...(container.closest('#compare-root') ?? container)
      .querySelectorAll('.maplibregl-ctrl, button, [role="button"], input')]
      .filter(el => !panel.contains(el) && el.getClientRects().length && getComputedStyle(el).visibility === 'visible')
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width && r.height && r.right > rect.left && r.left < rect.right && r.bottom > rect.top && r.top < rect.bottom);
    const options = [
      [point.x - w/2, point.y - h - 10],
      [point.x + gap, point.y - h - 10], [point.x - w - gap, point.y - h - 10],
      [point.x + gap, point.y], [point.x - w - gap, point.y],
      [point.x - w/2, point.bottom + 10],
      [rect.width / 2 - w / 2, rect.height - h - margin - 30],
      [rect.width / 2 - w / 2, margin + 42],
      [margin, rect.height - h - margin - 30]
    ];
    let best, low = Infinity;
    for (const [x,y] of options) {
      const px = clamp(x,rect.width - w), py = clamp(y,rect.height - h);
      let score = Math.hypot(px-x,py-y) + 0.04*Math.hypot(px + w/2-point.x,py + h/2-point.y);
      if (py+h > point.y-4) score += 130;
      if (px - 4 < point.x && px+w+4 > point.x && py-4 < point.bottom && py+h+4 > point.y) score += 4000;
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
  function clear(publish = true) {
    cancelClickRetry();
    if (publish) {
      restoreId = undefined;
      onSelection(null);
    }
    pending?.abort();
    pending = undefined;
    selection = undefined;
    for (const {mesh,own} of overlays) { mesh.removeFromParent(); if (own) mesh.geometry.dispose(); }
    overlays = [];
    panel.hidden = true;
    lastPosition = undefined;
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
    const buildingNo = typeof a?.gebnr === 'string' && !/^n\.[vn]\.$/i.test(a.gebnr.trim())
      ? a.gebnr.trim() : undefined;
    // Zürich AV uses BFS municipality + optional surveying district + insurance number.
    const bfs = Number(a?.ggdenr);
    const gvz = a?.gdekt === 'ZH' && Number.isInteger(bfs) && bfs > 0 && bfs <= 999 &&
      /^\d{3}(?:[A-Z]{2})?\d{5}$/.test(buildingNo ?? '') && buildingNo.slice(0,3) === String(bfs).padStart(3,'0');
    const egrid = /^CH\d{12}$/.test(a?.egrid ?? '') ? a.egrid : undefined;
    list(body, [
      ['EGID', info.egid],
      [gvz ? 'GVZ-Nr. (GWR)' : 'Amtliche Gebäudenummer', buildingNo],
      ['Gebäudehöhe (swisstopo)', buildingHeight(info.GESAMTHOEHE)],
      ['Baujahr', Number(a?.gbauj) > 0 ? a.gbauj : undefined],
      ['Geschosse', Number(a?.gastw) > 0 ? a.gastw : undefined],
      ['Wohnungen', a?.ganzwhg],
      [egrid ? 'EGRID' : 'Liegenschaftsnummer', egrid ?? a?.lparz],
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
    return readFeature(root,batch);
  }
  function readFeature(root,batch) {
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
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const {min,max} = geometry.boundingBox;
      const corners = [];
      for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z]) {
        corners.push(new Vector3(x,y,z));
      }
      overlays.push({mesh:overlay,own:!all,corners});
    }
    map.triggerRepaint();
  }
  async function open(found, restored = false) {
    clear(false);
    if (!restored) restoreId = undefined;
    selection = found;
    mark(found);
    onSelection(featureId(found.info));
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
        address:valid(record.attributes.strname_deinr)
          ? [record.attributes.strname_deinr,
             [record.attributes.dplz4,record.attributes.dplzname].filter(valid).join(' ')].filter(Boolean).join(', ')
          : undefined,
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
  function restoreFromRoot(root) {
    if (!restoreId || !root || selection || !root.batchTable) return;
    const byGml = restoreId.startsWith('gml:');
    let ids;
    try { ids = root.batchTable.getPropertyArray(byGml ? 'gml:id' : 'UUID'); } catch { return; }
    if (!Array.isArray(ids)) return;
    const normalize = byGml ? gmlId : uuid;
    const batch = ids.findIndex(id => normalize(id) === (byGml ? restoreId : restoreId.toLowerCase()));
    if (batch < 0 || !indexTile(root).has(batch)) return;
    const found = readFeature(root,batch);
    anchor = {mobile: anchor?.mobile ?? Boolean(window.matchMedia?.('(pointer: coarse)').matches)};
    void open(found,true);
  }
  function restoreFromVisible() {
    for (const root of getLayer()?.visible ?? []) {
      restoreFromRoot(root);
      if (selection) break;
    }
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
  function select(point, allowHover, mobile = false) {
    const cached = allowHover && hoverHit && !map.isMoving?.() && getLayer()?.visible?.has(hoverHit.root)
      && Math.abs(point.x-hoverX) < 0.75 && Math.abs(point.y-hoverY) < 0.75;
    const result = cached ? hoverHit : pick(point,true);
    const found = result && identify(result.hit,result.root);
    if (!found) return false;
    anchor = {mobile};
    if (selection?.root === found.root && selection.batch === found.batch) {
      queuePlace();
      map.triggerRepaint();
    } else void open(found);
    return true;
  }
  function choose(point, mobile) {
    cancelClickRetry();
    if (select(point,!mobile,mobile)) return;
    clear();
    if (!getLayer()) return;
    // A queued camera/tile update can finish just after the pointer event.
    // Retry at that frame once, without waiting for a map movement or GWR.
    clickRetry = () => {
      cancelClickRetry();
      if (!map.isMoving?.()) select(point,false,mobile);
    };
    map.on('render',clickRetry);
    map.triggerRepaint();
  }
  function click(event) {
    const original = event.originalEvent;
    if (original?.defaultPrevented || panel.contains(original?.target)) return;
    // Touch-generated compatibility clicks must neither select nor close the long-press result.
    if (original?.pointerType === 'touch' || original?.sourceCapabilities?.firesTouchEvents) return;
    if (!original?.pointerType && recentTouch && performance.now() - recentTouch.at < 700 &&
        Math.hypot(original?.clientX - recentTouch.x,original?.clientY - recentTouch.y) < 24) return;
    choose({x:event.point.x,y:event.point.y},false);
  }
  function cancelHold() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold = undefined;
  }
  function onMoveStart() {
    cancelHold();
    cancelClickRetry();
    resetCursor();
  }
  function onResize() {
    onMoveStart();
    queuePlace();
  }
  function touchStart(event) {
    if (event.pointerType !== 'touch') return;
    touchPointers.add(event.pointerId);
    if (touchPointers.size > 1) cancelHold();
    if (event.target !== canvas || touchPointers.size !== 1 || !event.isPrimary ||
        !getLayer() || map.isMoving?.()) return;
    resetCursor();
    const press = {id:event.pointerId,x:event.clientX,y:event.clientY};
    press.timer = setTimeout(() => {
      if (hold !== press || touchPointers.size !== 1 || !getLayer() || map.isMoving?.()) return;
      const box = canvas.getBoundingClientRect();
      choose({x:press.x-box.left,y:press.y-box.top},true);
    },HOLD_MS);
    hold = press;
  }
  function touchMove(event) {
    if (hold?.id === event.pointerId &&
        Math.hypot(event.clientX - hold.x,event.clientY - hold.y) > HOLD_SLOP) cancelHold();
  }
  function touchEnd(event) {
    if (!touchPointers.delete(event.pointerId)) return;
    if (event.type === 'pointerup') recentTouch = {x:event.clientX,y:event.clientY,at:performance.now()};
    if (hold?.id === event.pointerId) cancelHold();
  }
  function resetTouch() {
    touchPointers.clear();
    recentTouch = undefined;
    cancelHold();
  }
  function touchContextMenu(event) {
    if (hold || (event.pointerType === 'touch' && getLayer()) ||
        (!event.pointerType && recentTouch && performance.now() - recentTouch.at < 700 &&
         Math.hypot(event.clientX - recentTouch.x,event.clientY - recentTouch.y) < 24)) event.preventDefault();
  }
  const escape = event => { if (event.key === 'Escape' && (selection || restoreId)) clear(); };
  closeButton.addEventListener('click',() => clear());
  panel.addEventListener('keydown',escape);
  canvas.addEventListener('keydown',escape);
  canvas.addEventListener('pointermove',hover,{passive:true});
  canvas.addEventListener('pointerleave',resetCursor);
  canvas.addEventListener('contextmenu',touchContextMenu);
  document.addEventListener('pointerdown',touchStart,{capture:true,passive:true});
  document.addEventListener('pointermove',touchMove,{capture:true,passive:true});
  document.addEventListener('pointerup',touchEnd,{capture:true,passive:true});
  document.addEventListener('pointercancel',touchEnd,{capture:true,passive:true});
  window.addEventListener('blur',resetTouch);
  map.on('movestart',onMoveStart);
  map.on('resize',onResize);
  map.on('click',click);
  map.on('render',followBuilding);
  return {
    clear() { resetTouch(); clear(); resetCursor(); },
    restore(id) {
      if (!id) { clear(); return; }
      if (selection && featureId(selection.info) === id) return;
      clear(false);
      restoreId = id;
      restoreFromVisible();
    },
    showRoot(root) {
      hoverHit=undefined; hoverX=hoverY=undefined;
      restoreFromRoot(root);
    },
    hideRoot(root) {
      if (selection?.root === root) {
        restoreId ??= featureId(selection.info);
        if (restoreId) { clear(false); restoreFromVisible(); }
        else clear();
      }
      resetCursor();
    },
    destroy() {
      clear(false);
      map.off('click',click);
      map.off('render',followBuilding);
      resetCursor();
      canvas.removeEventListener('keydown',escape);
      canvas.removeEventListener('pointermove',hover);
      canvas.removeEventListener('pointerleave',resetCursor);
      canvas.removeEventListener('contextmenu',touchContextMenu);
      document.removeEventListener('pointerdown',touchStart,true);
      document.removeEventListener('pointermove',touchMove,true);
      document.removeEventListener('pointerup',touchEnd,true);
      document.removeEventListener('pointercancel',touchEnd,true);
      window.removeEventListener('blur',resetTouch);
      resetTouch();
      map.off('movestart',onMoveStart);
      map.off('resize',onResize);
      layout.disconnect();
      if (layoutFrame) cancelAnimationFrame(layoutFrame);
      container.removeEventListener('change',queuePlace);
      material.dispose();
      panel.remove();
    }
  };
}
