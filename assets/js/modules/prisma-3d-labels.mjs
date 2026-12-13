const TRANSPORT = 'transportation_label';
const OTHER_TRANSPORT = 'vm-prisma-transport-overlay';
const FIELD = 'vm-prisma-field-label';
const PIN = 'vm-prisma-place-pin';
const FIELD_COLOR = '#3a4b43';
// Only street names go behind the meshes. Route shields are a
// separate layer; rail, transit and ferry names stay with the other labels.
const streets = ['motorway','trunk','primary','secondary','tertiary',
  'minor','residential','unclassified','service','living_street','pedestrian',
  'road','street',
  'motorway_link','trunk_link','primary_link','secondary_link','tertiary_link'];
// [text size, stem size] in screen space. Dense house/POI labels remain
// visually secondary to place names and still share MapLibre collision.
const pinStyles = {
  place_other:[14,1], place_town_village:[16,1], place_city:[18,1], place_country:[17,1],
  poi_rank1:[14,.75], poi_rank2:[13,.7], park_label:[14,.8], aerodrome_label:[14,.8],
  water_name_point_label:[14,.8],
  area_name_glacier_point_label:[13,.8],
  area_name_massif_label:[14,.8], peaks_rank1:[14,.8], peaks_rank2:[13,.75],
  'Gebäudeadressen':[11,.55]
};
const keepUnlabelledIcon = new Set(['poi_rank1','poi_rank2','aerodrome_label']);

// Point-of-interest visibility uses step expressions. Merge their stop
// sets so the original icon-only fallback and the name-controlled pin both
// retain their own visibility thresholds, with zoom at the top level.
function poiPinOpacity(textOpacity, iconOpacity, hasName) {
  const steps = rule => rule?.[0] === 'step' && rule[1]?.[0] === 'zoom' ? rule.slice(2) : [rule];
  const text = steps(textOpacity), icon = steps(iconOpacity);
  const stops = [...new Set([text,icon].flatMap(rule => rule.filter((_,i) => i % 2 === 1)))].sort((a,b) => a-b);
  const at = (rule,zoom) => {
    let value = rule[0];
    for (let i=1;i<rule.length && rule[i]<=zoom;i+=2) value = rule[i+1];
    return value;
  };
  const atZoom = zoom => ['case', hasName, at(text,zoom), at(icon,zoom)];
  return stops.length ? ['step',['zoom'],atZoom(-Infinity),...stops.flatMap(z => [z,atZoom(z)])] : atZoom(0);
}

// A non-SDF sprite per actual text colour. Raster fallback icons and SDF
// pins cannot share one MapLibre symbol bucket, so keep all these raster.
function pinColorExpression(color, variants) {
  if (Array.isArray(color) && color[0] === 'match') {
    // Keep the same feature tests, changing only the outputs to image ids.
    return color.map((term,i) => i >= 3 && (i % 2 === 1 || i === color.length - 1)
      ? pinColorExpression(term, variants) : term);
  }
  const hex = typeof color === 'string' && color.match(/^#([\da-f]{6})$/i);
  const rgb = typeof color === 'string' && color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*(\d*\.?\d+))?\s*\)$/i);
  const rgba = hex ? [0,2,4].map(i => parseInt(hex[1].slice(i,i+2),16)).concat(255)
    : rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Math.round(Number(rgb[4] ?? 1) * 255)]
    : [0,0,0,255];
  const id = PIN + '-' + rgba.join('-');
  variants.set(id,rgba);
  return id;
}

function pinImage(rgba) {
  const width = 20, height = 48, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - 9.5, dy = y - 41.5;
      const core = (Math.abs(dx) <= 1.5 && y >= 2 && y < 42) || dx * dx + dy * dy <= 4.2 ** 2;
      const halo = (Math.abs(dx) <= 3.5 && y < 43) || dx * dx + dy * dy <= 6 ** 2;
      if (halo) data.set(core ? rgba : [250, 249, 244, 220], (y * width + x) * 4);
    }
  }
  return {width, height, data};
}

export function arrangePrisma3DLabels(map, layers) {
  const transport = layers.find(layer => layer.id === TRANSPORT && layer.type === 'symbol');
  const overlay = layers.filter(layer => layer.type === 'symbol' && layer.id !== TRANSPORT);
  if (!transport || !overlay.length) return null;
  const originalOrder = layers.map(layer => layer.id);
  const withClasses = op => ['all', transport.filter ?? ['has', 'class'], [op, 'class', ...streets]];
  map.setFilter(TRANSPORT, withClasses('in'));
  // Keep the original relative priority of all non-street symbols. Models
  // are inserted between this final overlay block and the rest of the map.
  const otherTransport = {...transport, id: OTHER_TRANSPORT, filter: withClasses('!in')};
  for (const layer of layers) {
    if (layer.type !== 'symbol') continue;
    if (layer.id === TRANSPORT) map.addLayer(otherTransport);
    else map.moveLayer(layer.id);
  }
  const firstSymbol = layers.find(layer => layer.type === 'symbol')?.id;
  const anchor = firstSymbol === TRANSPORT ? OTHER_TRANSPORT : overlay[0].id;
  const variants = new Map();
  const fieldPin = pinColorExpression(FIELD_COLOR, variants);
  const fieldSource = layers.find(layer => layer.id === 'area_name_massif_label')?.source;
  if (fieldSource) map.addLayer({
    id: FIELD, type: 'symbol', source: fieldSource, 'source-layer': 'area_name', minzoom: 15.5,
    filter: ['all', ['==', '$type', 'Point'], ['==', 'class', 'place'], ['==', 'subclass', 'field']],
    layout: {
      'visibility': 'none', 'text-field': ['get', 'name:latin'],
      'text-font': ['Frutiger Neue Italic'], 'text-size': 13, 'text-anchor': 'bottom',
      'text-offset': [0, -2], 'text-padding': 2, 'text-max-width': 11,
      'text-pitch-alignment': 'viewport', 'text-rotation-alignment': 'viewport',
      'icon-image': fieldPin, 'icon-anchor': 'bottom', 'icon-pitch-alignment': 'viewport',
      'icon-rotation-alignment': 'viewport', 'icon-padding': 1
    },
    paint: {'text-color': FIELD_COLOR, 'text-halo-color': '#faf9f4', 'text-halo-width': 1.5}
  }, anchor);
  const pinLayers = overlay.filter(layer =>
    (layer.layout?.['symbol-placement'] ?? 'point') === 'point' && Object.hasOwn(pinStyles,layer.id));
  const pinByLayer = new Map(pinLayers.map(layer => [layer.id, pinColorExpression(layer.paint?.['text-color'] ?? '#000000',variants)]));
  const painted = 'icon-opacity';
  const raisedLayout = {
    'icon-anchor': 'bottom', 'icon-rotation-alignment': 'viewport',
    'icon-pitch-alignment': 'viewport', 'icon-padding': 1, 'icon-optional': false,
    'text-anchor': 'bottom', 'text-rotation-alignment': 'viewport',
    'text-pitch-alignment': 'viewport',
    'text-radial-offset': null, 'text-variable-anchor': null, 'text-rotate': null, 'icon-offset': null,
    'text-optional': false
  };
  let pinned = false;
  function setPins(on) {
    if (pinned === on) return;
    pinned = on;
    if (on) for (const [id,rgba] of variants) {
      if (!map.hasImage(id)) map.addImage(id, pinImage(rgba), {pixelRatio: 2});
    }
    for (const layer of pinLayers) {
      if (!map.getLayer(layer.id)) continue;
      const [size, stem] = pinStyles[layer.id];
      const nameKey = layer.id === 'Gebäudeadressen' ? 'Hausnummer' : 'name:latin';
      const hasName = ['!=', ['to-string', ['coalesce', ['get', nameKey], '']], ''];
      const layout = {...raisedLayout, 'text-size': size, 'icon-size': stem,
        'text-offset': [0, -(24 * stem + 2) / size],
        'icon-image': ['case', hasName, pinByLayer.get(layer.id), keepUnlabelledIcon.has(layer.id) ? layer.layout['icon-image'] : '']};
      for (const [key,value] of Object.entries(layout)) {
        map.setLayoutProperty(layer.id, key, on ? value : (layer.layout[key] ?? null));
      }
      const textOpacity = layer.paint?.['text-opacity'] ?? 1;
      const iconOpacity = layer.paint?.[painted] ?? null;
      const pinOpacity = keepUnlabelledIcon.has(layer.id)
        ? poiPinOpacity(textOpacity, iconOpacity ?? 1, hasName)
        : textOpacity;
      map.setPaintProperty(layer.id, painted, on ? pinOpacity : iconOpacity);
    }
    if (fieldSource && map.getLayer(FIELD)) map.setLayoutProperty(FIELD, 'visibility', on ? 'visible' : 'none');
    if (!on) for (const id of variants.keys()) {
      if (map.hasImage(id)) map.removeImage(id);
    }
  }
  function syncPins() {
    // A screen-space leader from the existing source point, not a surveyed
    // elevation. Flat views keep the original symbols.
    setPins(Boolean(map.getTerrain()) && map.getPitch() >= 28 && map.getZoom() >= 13.5);
  }
  map.on('moveend', syncPins);
  return {
    beforeLayer: fieldSource ? FIELD : anchor,
    syncPins,
    dispose(restore = true) {
      map.off('moveend', syncPins);
      if (!restore) return;
      setPins(false);
      if (fieldSource && map.getLayer(FIELD)) map.removeLayer(FIELD);
      if (map.getLayer(OTHER_TRANSPORT)) map.removeLayer(OTHER_TRANSPORT);
      if (map.getLayer(TRANSPORT)) map.setFilter(TRANSPORT, transport.filter ?? null);
      // Reverse insertion restores the original interleaving with line/fill layers.
      const moved = new Set(overlay.map(layer => layer.id));
      let before;
      for (const id of originalOrder.reverse()) {
        if (!map.getLayer(id)) continue;
        if (moved.has(id)) map.moveLayer(id, before);
        before = id;
      }
    }
  };
}
