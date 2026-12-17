import { BufferGeometry, Float32BufferAttribute, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector2, Vector3 } from 'three';

const HEAT = {7400:'Kein Wärmeerzeuger',7410:'Wärmepumpe',7411:'Wärmepumpe',7420:'Thermische Solaranlage',7421:'Thermische Solaranlage',7430:'Heizkessel',7431:'Heizkessel',7432:'Heizkessel (nicht kondensierend)',7433:'Heizkessel (nicht kondensierend)',7434:'Heizkessel (kondensierend)',7435:'Heizkessel (kondensierend)',7436:'Ofen',7440:'Wärmekraftkopplung',7441:'Wärmekraftkopplung',7450:'Elektrospeicherheizung',7451:'Elektrospeicherheizung',7452:'Elektrodirektheizung',7460:'Wärmetauscher',7461:'Wärmetauscher',7499:'Anderer Wärmeerzeuger'};
const ENERGY = {7501:'Luft',7510:'Erdwärme',7511:'Erdwärmesonde',7512:'Erdregister',7513:'Wasser',7520:'Gas',7530:'Heizöl',7540:'Holz',7541:'Stückholz',7542:'Pellets',7543:'Holzschnitzel',7550:'Abwärme',7560:'Strom',7570:'Solare Wärme',7580:'Fernwärme',7581:'Fernwärme (Hochtemperatur)',7582:'Fernwärme (Niedertemperatur)',7598:'Unbestimmt',7599:'Andere Energiequelle'};
const GWR = 'https://api3.geo.admin.ch/rest/services/ech/MapServer/';
const GWR_LAYER = 'ch.bfs.gebaeude_wohnungs_register';
const HOLD_MS = 480, HOLD_SLOP = 10;
const HEIGHT_SOURCE = 'https://www.swisstopo.admin.ch/de/landschaftmodell-swissbuildings3d-3-0-beta';
let heightHelpSequence = 0;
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

// Generate candidates beside real control edges, not from fixed mobile rail widths.
function findBuildingCardPosition(point,w,h,width,height,blocks) {
  const margin = 8, gap = 9;
  if (!w || !h || width < w+2*margin || height < h+2*margin) return;
  const clamp = (v,max) => Math.max(margin,Math.min(v,max-margin));
  const x0 = point.x-w/2, y0 = point.y-h-25;
  const xs = new Set([x0, margin, width-w-margin, point.x-w-gap, point.x+gap]
    .concat(blocks.flatMap(b=>[b.left-w-gap,b.right+gap])).map(x=>clamp(x,width-w)));
  const ys = new Set([y0, margin, height-h-margin, point.y+22]
    .concat(blocks.flatMap(b=>[b.top-h-gap,b.bottom+gap])).map(y=>clamp(y,height-h)));
  let best, cost = Infinity;
  for (const y of ys) for (const x of xs) {
    if (blocks.some(b=> x < b.right+gap && x+w > b.left-gap && y < b.bottom+gap && y+h > b.top-gap)) continue;
    if (point.x > x-gap && point.x < x+w+gap && point.y > y-gap && point.y < y+h+gap) continue;
    const score = Math.hypot((x-x0)*.72,y-y0) + (y+h > point.y ? 90 : 0);
    if (score < cost) { cost = score; best = {x,y}; }
  }
  return best;
}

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
  const makePinPart = tag => document.createElementNS('http://www.w3.org/2000/svg',tag);
  const tether = makePinPart('svg');
  tether.setAttribute('class','vm-building-roof-pin');
  tether.setAttribute('aria-hidden','true');
  const pinHalo = makePinPart('path'), pinLine = makePinPart('path'), pinDot = makePinPart('circle');
  pinDot.setAttribute('r','4');
  tether.append(pinHalo,pinLine,pinDot);
  map.getContainer().append(tether,panel);
  const container = map.getContainer(), canvas = map.getCanvas();
  const controlRoot = container.closest('#compare-root') ?? container;
  const controlSelector = [
    '.maplibregl-ctrl', '.maplibregl-popup', '.vm-city-credit', '.vm-3d-settings',
    '.vectormap-search-panel.is-open', '.vtb-basemap-control[data-open="true"] .vtb-panel:not([hidden])',
    '.maplibregl-compare .compare-swiper-vertical', '.maplibregl-compare .compare-swiper-horizontal'
  ].join(',');
  const portalSelector = '.vectormap-ogc-panel.is-open .vectormap-ogc-catalog,.vectormap-ogc-layer-details.is-open';
  const menuSelector = '.vtb-basemap-control,.vectormap-search-panel,.vectormap-ogc-panel,.vectormap-ogc-layer-details';
  function protectedAreas(rect) {
    const areas = [];
    for (const el of [...controlRoot.querySelectorAll(controlSelector), ...document.querySelectorAll(portalSelector)]) {
      if (!el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') continue;
      const b = el.getBoundingClientRect();
      if (b.width <= 0 || b.height <= 0 || b.left >= rect.right || b.right <= rect.left ||
          b.top >= rect.bottom || b.bottom <= rect.top) continue;
      areas.push({left:b.left-rect.left, top:b.top-rect.top, right:b.right-rect.left, bottom:b.bottom-rect.top});
    }
    return areas;
  }
  const pointer = new Vector2(), ray = new Raycaster(), cache = new Map();
  const meshIndex = new WeakMap(), hits = [];
  // Rank visible intersections ourselves: the renderer also tracks active but hidden tiles.
  ray.firstHitOnly = false;
  const projected = new Vector3();
  let overlays = [], selection, pending, anchor, hoverFrame, hoverPoint, restoreId;
  let lastPosition, roof, queuedFocus;
  let heightHelpOpen = false;
  const heightHelpId = 'vm-building-height-help-' + ++heightHelpSequence;
  let hoverX, hoverY, lastHover = 0, layoutFrame, hoverHit, clickRetry;
  const touchPointers = new Set();
  let hold, recentTouch;
  function queuePlace() {
    if (layoutFrame) return;
    layoutFrame=requestAnimationFrame(() => { layoutFrame=undefined; placePanel(); });
  }

  function buildingScreenBounds(allowClippedRoof = false) {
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
    let x = (Math.max(-1,left) + Math.min(1,right)) / 2, y = top;
    if (roof) {
      projected.copy(roof.vertex).applyMatrix4(roof.mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const inFront = projected.z < 0;
      projected.applyMatrix4(camera.projectionMatrix);
      if (inFront && Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1 && Math.abs(projected.z) <= 1) {
        x = projected.x;
        y = -projected.y;
      } else if (!allowClippedRoof) return;
    }
    return {
      x: offsetX + (x + 1)*canvas.clientWidth/2,
      y: offsetY + (y + 1)*canvas.clientHeight/2,
      centreX: offsetX + (left + right + 2)*canvas.clientWidth/4,
      centreY: offsetY + (top + bottom + 2)*canvas.clientHeight/4
    };
  }

  function followBuilding() {
    if (panel.hidden || !anchor) return;
    const point = buildingScreenBounds();
    if (!point) {
      lastPosition = undefined;
      tether.classList.remove('vm-building-pin-visible');
      panel.classList.remove('vm-building-placed');
      return;
    }
    if (lastPosition && Math.abs(point.x-lastPosition.x) < 0.5 &&
        Math.abs(point.y-lastPosition.y) < 0.5) return;
    placePanel(point);
  }

  function placePanel(point = buildingScreenBounds()) {
    if (panel.hidden || !anchor || !point) {
      panel.classList.remove('vm-building-placed');
      tether.classList.remove('vm-building-pin-visible');
      lastPosition = undefined;
      return;
    }
    lastPosition = point;
    const rect = container.getBoundingClientRect();
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const spot = findBuildingCardPosition(point,w,h,rect.width,rect.height,protectedAreas(rect));
    if (!spot) {
      panel.classList.remove('vm-building-placed');
      tether.classList.remove('vm-building-pin-visible');
      return;
    }
    const {x,y} = spot;
    panel.style.left = x+'px';
    panel.style.top = y+'px';
    panel.classList.add('vm-building-placed');
    const horizontallyOutside = point.x < x || point.x > x+w;
    const verticallyAligned = point.y >= y+8 && point.y <= y+h-8;
    let path;
    if (horizontallyOutside && verticallyAligned) {
      const right = point.x > x+w;
      const endX = right ? x+w : x;
      const outX = endX+(right ? 8 : -8);
      path = `M ${endX} ${point.y} H ${outX} L ${point.x} ${point.y}`;
    } else {
      const below = y >= point.y;
      const endY = below ? y : y+h;
      const endX = Math.max(x+10,Math.min(point.x,x+w-10));
      const midY = Math.abs(point.y-endY) > 8 ? endY+(below ? -8 : 8) : endY;
      path = `M ${endX} ${endY} V ${midY} L ${point.x} ${point.y}`;
    }
    pinHalo.setAttribute('d',path);
    pinLine.setAttribute('d',path);
    pinDot.setAttribute('cx',point.x);
    pinDot.setAttribute('cy',point.y);
    tether.classList.toggle('vm-building-pin-visible',point.y < y || point.y > y+h || point.x < x || point.x > x+w);
  }

  function focusBuilding() {
    const point = buildingScreenBounds(true);
    if (!point || !selection || typeof map.panBy !== 'function') return;
    const rect = container.getBoundingClientRect();
    const targetY = Math.min(rect.height-36,
      Math.max(rect.height*(anchor.mobile ? .73 : .66), panel.offsetHeight+67));
    const offset = [point.x-rect.width/2,point.y-targetY];
    if (Math.hypot(...offset) < 4) return;
    map.panBy(offset,{duration:330},{vmBuildingFocus:true});
  }

  function closePopup() {
    const point = buildingScreenBounds(true);
    const rect = container.getBoundingClientRect();
    clear();
    if (point) {
      const offset = [point.centreX-rect.width/2,point.centreY-rect.height/2];
      if (Math.hypot(...offset) >= 4) map.panBy?.(offset,{duration:300},{vmBuildingFocus:true});
    }
  }

  const layout = new ResizeObserver(queuePlace);
  layout.observe(panel);
  layout.observe(container);
  // Re-place when a drawer opens or controls change even if the map is stationary.
  const controlChanges = new MutationObserver(changes => {
    if (!panel.hidden && changes.some(({target})=>
      !panel.contains(target) && !tether.contains(target) &&
      (target === controlRoot || target === container || target.closest?.(menuSelector) ||
       (controlRoot.contains(target) && (target.closest?.(controlSelector) ||
        target.matches?.('.maplibregl-control-container, [class^="maplibregl-ctrl-"]')))))) queuePlace();
  });
  controlChanges.observe(document.body,{subtree:true,childList:true,attributes:true,
    attributeFilter:['hidden','class','open','aria-expanded','style','data-open']});
  controlRoot.addEventListener('change',queuePlace);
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
    roof = queuedFocus = undefined;
    heightHelpOpen = false;
    tether.classList.remove('vm-building-pin-visible');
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
      const field = control('dd', String(value));
      field.title = String(value);
      dl.append(control('dt', name), field);
    }
    if (dl.childElementCount) parent.append(dl);
  }
  function display(info, gwr, message) {
    const a = gwr?.building;
    const restoreHelpFocus = body.contains(document.activeElement) &&
      document.activeElement.matches('.vm-building-height-info');
    title.replaceChildren();
    const street = gwr?.address ?? '3D-Gebäude';
    title.append(control('span', street + (gwr?.locality ? ',' : '')));
    if (gwr?.locality) title.append(control('span',gwr.locality,'vm-building-locality'));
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
      [gvz ? 'GVZ-Nr.' : 'Gebäude-Nr.', buildingNo],
      [egrid ? 'EGRID' : 'Parzelle', egrid ?? a?.lparz],
      ['Heizung', a && ([7580,7581,7582].includes(Number(a.genh1)) ? 'Fernwärme' : heating(a,1))]
    ]);
    const stats = control('div','','vm-building-stats');
    const heightHelp = control('p', '', 'vm-building-height-help');
    heightHelp.id = heightHelpId;
    heightHelp.hidden = !heightHelpOpen;
    const source = control('a','swisstopo: swissBUILDINGS³D');
    source.href = HEIGHT_SOURCE;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    heightHelp.append(
      document.createTextNode('Vectormap übernimmt die Höhe direkt aus den 3D Tiles von '),
      source,
      document.createTextNode(' (Attribut GESAMTHOEHE) und berechnet sie nicht selbst. Der Wert ist der Höhenunterschied zwischen Geländebezugspunkt und höchstem Punkt des modellierten Dachs. Für Baurecht und Brandschutz ist dieser Modellwert nicht massgebend.')
    );
    const heightButton = control('button','ⓘ','vm-building-height-info');
    heightButton.type = 'button';
    heightButton.setAttribute('aria-label','Quelle und Bedeutung der Gebäudehöhe');
    heightButton.setAttribute('aria-controls',heightHelpId);
    heightButton.setAttribute('aria-expanded',String(heightHelpOpen));
    heightButton.addEventListener('click', () => {
      heightHelpOpen = !heightHelpOpen;
      heightHelp.hidden = !heightHelpOpen;
      heightButton.setAttribute('aria-expanded',String(heightHelpOpen));
      queuePlace();
    });
    function stat(label,value,button) {
      if (!valid(value)) return;
      const item = control('span');
      item.append(control('small',label));
      if (button) item.append(button);
      item.append(control('b',String(value)));
      stats.append(item);
    }
    const height = buildingHeight(info.GESAMTHOEHE);
    stat('Höhe',height === 'Nicht verfügbar' ? '–' : height,heightButton);
    stat('Baujahr', Number(a?.gbauj) > 0 ? a.gbauj : undefined);
    stat('Geschosse', Number(a?.gastw) > 0 ? a.gastw : undefined);
    stat('Wohnungen',a?.ganzwhg);
    body.append(stats,heightHelp);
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
    panel.classList.toggle('vm-building-touch', Boolean(anchor?.mobile));
    if (restoreHelpFocus) heightButton.focus({preventScroll:true});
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
    // The renderer's local scene uses east / up / south. Find a real vertex
    // on the selected roof once, then keep it in mesh space across camera moves.
    let highest = -Infinity;
    const vertex = new Vector3();
    for (const {mesh} of overlays) {
      const pos = mesh.geometry.getAttribute('position');
      for (let i=0; i<(pos?.count ?? 0); i++) {
        vertex.set(pos.getX(i),pos.getY(i),pos.getZ(i));
        const up = projected.copy(vertex).applyMatrix4(mesh.matrixWorld).y;
        if (up > highest) {
          highest = up;
          roof = {mesh,vertex:vertex.clone()};
        }
      }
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
    function show(data, message) {
      display(info,data,message);
      if (restored) return;
      if (anchor.mobile && touchPointers.size) queuedFocus = found;
      else focusBuilding();
    }
    if (!info.egid) { show(null,'Keine EGID im 3D-Modell vorhanden.'); return; }
    if (cache.has(info.egid)) { const data = cache.get(info.egid); show(data,data ? '' : 'Kein GWR-Eintrag gefunden.'); return; }
    show(null,'GWR-Daten werden geladen …');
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
        locality:valid(record.attributes.strname_deinr)
          ? [record.attributes.dplz4,record.attributes.dplzname].filter(valid).join(' ') : undefined,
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
  function onMoveStart(event) {
    if (!event?.vmBuildingFocus) queuedFocus = undefined;
    cancelHold();
    cancelClickRetry();
    resetCursor();
  }
  function onResize() {
    onMoveStart();
    queuePlace();
  }
  function touchStart(event) {
    // The browser owns selection gestures inside the popup.
    if (event.pointerType !== 'touch' || panel.contains(event.target)) return;
    touchPointers.add(event.pointerId);
    if (touchPointers.size > 1) { queuedFocus = undefined; cancelHold(); }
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
        Math.hypot(event.clientX - hold.x,event.clientY - hold.y) > HOLD_SLOP) { queuedFocus = undefined; cancelHold(); }
  }
  function touchEnd(event) {
    if (!touchPointers.delete(event.pointerId)) return;
    if (event.type === 'pointerup') recentTouch = {x:event.clientX,y:event.clientY,at:performance.now()};
    if (hold?.id === event.pointerId) cancelHold();
    if (!touchPointers.size) {
      const focus = event.type === 'pointerup' && queuedFocus && queuedFocus === selection;
      queuedFocus = undefined;
      if (focus) focusBuilding();
    }
  }
  function resetTouch() {
    queuedFocus = undefined;
    touchPointers.clear();
    recentTouch = undefined;
    cancelHold();
  }
  function touchContextMenu(event) {
    if (hold || (event.pointerType === 'touch' && getLayer()) ||
        (!event.pointerType && recentTouch && performance.now() - recentTouch.at < 700 &&
         Math.hypot(event.clientX - recentTouch.x,event.clientY - recentTouch.y) < 24)) event.preventDefault();
  }
  const escape = event => { if (event.key === 'Escape' && (selection || restoreId)) closePopup(); };
  closeButton.addEventListener('click',closePopup);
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
      controlChanges.disconnect();
      if (layoutFrame) cancelAnimationFrame(layoutFrame);
      controlRoot.removeEventListener('change',queuePlace);
      material.dispose();
      tether.remove();
      panel.remove();
    }
  };
}
