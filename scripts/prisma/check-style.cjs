const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = process.argv[2] ?? '.';
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const style = JSON.parse(read('styles/ch.vectormap.prisma.json'));
const ids = style.layers.map(layer => layer.id);
const omitted = ['LS_Liegenschaften', 'LS_Liegenschaften_projektiert', 'LS_Grenzpunkte'];
const lightIds = JSON.parse(read('styles/ch.vectormap.lightbasemap.json')).layers.map(layer => layer.id);
for (const id of omitted) assert(!ids.includes(id) && lightIds.includes(id));
for (const id of ['Gebäudeadressen', 'poi_rank1', 'poi_rank2', 'av_building', 'boundary']) assert(ids.includes(id), id);
const indexes = ['water', 'stadt-lake-depth', 'water_outline'].map(id => ids.indexOf(id));
assert(indexes.every((i, n) => i >= 0 && (!n || i > indexes[n - 1])));
// At the generalized→AV handoff the visible water should not change through
// source alpha or hue, assuming the same geographic coverage.
const layer = id => style.layers.find(l => l.id === id);
for (const id of ['contour_line_pt', 'spot_elevation']) {
  assert(!ids.includes(id) && lightIds.includes(id));
}
assert(ids.includes('contour_line') && ids.includes('contour_line_blue'));
const water = layer('water');
const avWater = layer('av_water');
assert(ids.indexOf('landcover') < ids.indexOf('av_forest'));
assert(ids.indexOf('av_forest') < ids.indexOf('water'));
assert(ids.indexOf('water') < ids.indexOf('av_water'));
assert(ids.indexOf('av_water') < ids.indexOf('av_road'));
assert.equal(water.paint['fill-color'], '#8ca4a9');
assert.equal(water.paint['fill-color'], avWater.paint['fill-color']);
assert.equal(layer('building').paint['fill-color'], layer('av_building').paint['fill-color']);
assert.equal(layer('road_fill').paint['line-color'], layer('av_road').paint['fill-color']);
function opacityAt(rule, zoom) {
  if (typeof rule === 'number') return rule;
  if (rule[0] === 'step') {
    let value = rule[2];
    for (let i = 3; i < rule.length && zoom >= rule[i]; i += 2) value = rule[i + 1];
    return value;
  }
  const stops = rule.slice(3);
  if (zoom <= stops[0]) return stops[1];
  for (let i = 2; i < stops.length; i += 2) {
    if (zoom <= stops[i]) {
      return stops[i - 1] + (stops[i + 1] - stops[i - 1]) * (zoom - stops[i - 2]) / (stops[i] - stops[i - 2]);
    }
  }
  return stops.at(-1);
}
const activeAt = (layer,zoom) => zoom >= (layer.minzoom ?? 0) && zoom < (layer.maxzoom ?? Infinity);
// MapLibre checks the zoom used to build a tile separately from camera paint.
const drawableFill = (layer, cameraZoom, tileZoom = cameraZoom) =>
  activeAt(layer, cameraZoom) && activeAt(layer, tileZoom) &&
  opacityAt(layer.paint['fill-opacity'], cameraZoom) > 0;
const coarseWater = ['water','water_line','water_line_intermittent','water_outline'].map(layer);
const avWaterFamily = ['av_water','av_water_tank'].map(layer);
for (const z of [14,14.9,14.9999,15,15.0001,16,17,19,22]) {
  assert.equal(coarseWater.some(l=>activeAt(l,z)), z < 15, 'coarse water at ' + z);
  assert.equal(avWaterFamily.every(l=>drawableFill(l,z)), z >= 15, 'detailed water at ' + z);
  assert.equal(water.paint['fill-opacity'], 1);
  assert.equal(opacityAt(avWater.paint['fill-opacity'], z), z < 15 ? 0 : water.paint['fill-opacity']);
}
const landShade = layer('vm-relief-shading');
assert.deepEqual(style.layers.filter(l=>l.type==='hillshade').map(l=>l.id),[landShade.id]);
assert(!style.sources['relief_v1.0.0']);
assert.equal(style.sources[landShade.source].url,'https://tiles.mapterhorn.com/tilejson.json');
assert.equal(style.sources[landShade.source].encoding,'terrarium');
assert.equal(style.sources[landShade.source].maxzoom,17);
assert(ids.indexOf('av_forest') < ids.indexOf(landShade.id));
assert(ids.indexOf(landShade.id) < ids.indexOf('water'));

// Coarse and detailed surfaces never paint at the same camera zoom.
// AV geometry can still be prepared at lower tile zooms.
const coarseLand = ['landcover','landcover_casing','landuse','landuse_outline','pattern_landcover',
  'landuse_parking','landuse_parking_outline','building','construct',
  'aeroway_polygon_fill','aeroway_polygon_casing','road_fill','road_casing'].map(layer);
const avGround = style.layers.filter(l=>l.source==='vectormap_av' && l['source-layer']==='Bodenbedeckung' && l.id.startsWith('av_'));
assert(!ids.includes('building_casing'));
for (const id of ['road_casing','road_fill']) {
  const bridge = layer('prisma-covered-bridge-'+id);
  assert.equal(bridge.minzoom,15);
  assert.equal(bridge.maxzoom,17);
  assert.deepEqual(bridge.filter.at(-1),['==',['get','subclass'],'covered_bridge']);
}

for (const l of coarseLand) assert(l.maxzoom <= 15, l.id);
for (const l of avGround) {
  assert.equal(l.minzoom,13,l.id);
  assert.deepEqual(l.paint['fill-opacity'], ['step',['zoom'],0,15,l.id==='av_forest'?.65:1],l.id);
  for (const tileZoom of [13,14,15]) {
    assert(!drawableFill(l, 14.9999, tileZoom), l.id);
    assert(drawableFill(l, 15.52, tileZoom), l.id);
  }
  assert(!drawableFill(l, 15.52, 12), l.id);
}
for (const z of [14.9999,15,15.0001,17,22]) {
  assert.equal(avGround.every(l=>drawableFill(l,z)),z>=15);
  assert(!avGround.some(l=>drawableFill(l,z)) || !coarseLand.some(l=>activeAt(l,z)));
}
assert.deepEqual(layer('av_farmland').paint['fill-color'].slice(3),[15,'#ecebdf',17.8,'#e7e8da']);
const forestOpacity = layer('landcover').paint['fill-opacity'];
assert.equal(forestOpacity.at(-1)[2],opacityAt(layer('av_forest').paint['fill-opacity'], 15));
assert.equal(opacityAt(layer('stadt-lake-depth').paint['raster-opacity'], 17), 1);
assert(!ids.includes('stadt-lake-shade'));
assert(!style.sources['stadt-romanshorn-shade']);
const depthSource = style.sources['stadt-romanshorn-depth'];
assert.equal(layer('stadt-lake-depth').source, 'stadt-romanshorn-depth');
assert.equal(depthSource.url, '/assets/prisma/romanshorn-water-depth-av.webp');
assert(fs.statSync(path.join(root, depthSource.url)).size > 1000);

const sprite = style.sprite.find(entry => entry.id === 'stadt').url;
for (const suffix of ['', '@2x']) {
  const atlas = JSON.parse(read(sprite + suffix + '.json'));
  assert(fs.statSync(path.join(root, sprite + suffix + '.png')).size > 1000);
  for (const layer of style.layers.filter(layer => layer.id.startsWith('stadt-material-'))) {
    assert.equal(layer.minzoom, 13, layer.id);
    assert.equal(opacityAt(layer.paint['fill-opacity'], 14.9999), 0, layer.id);
    const tile = atlas[layer.paint['fill-pattern'].split(':')[1]];
    assert(tile && tile.width === tile.height && (tile.width & (tile.width - 1)) === 0);
  }
}

const sourceAttribution = style.sources[landShade.source].attribution;
assert.match(sourceAttribution, /© Mapterhorn/);
assert.match(sourceAttribution, /swissbathy3d">© swisstopo<\/a>/);
assert(!sourceAttribution.includes("Tiefenfarben"));
const app = read('maps/map/index.html');
const cache = read('service-worker.js');
assert(!/prisma-info/.test(app + cache));
assert(read('assets/js/modules/compare-map.js').includes('new maplibregl.AttributionControl({ compact: true })'));
const publicAssets = [depthSource.url, '/assets/prisma/preview-winterthur-altstadt-3d.webp',
  '/assets/prisma/preview-winterthur-altstadt-3d-square.webp',
  ...['', '@2x'].flatMap(suffix => ['json', 'png'].map(ext => sprite + suffix + '.' + ext))];
for (const asset of publicAssets) assert(cache.includes('"./' + asset.slice(1) + '"'), asset);
const gallery = read('styles/index.html');
const picker = read('assets/js/modules/basemap-control.js');
assert(gallery.includes('../assets/prisma/preview-winterthur-altstadt-3d.webp'));
assert(picker.includes('../../prisma/preview-winterthur-altstadt-3d-square.webp'));
assert(gallery.includes('style.css?v=prisma-preview'));
assert(app.includes('basemap-control.js?v=prisma-3d-default'));
assert(cache.includes('./assets/js/modules/basemap-control.js?v=prisma-3d-default'));
assert(cache.includes('./assets/css/style.css?v=prisma-preview'));
assert.match(read('assets/css/style.css'), /\.style-preview--prisma > img\s*\{[^}]*object-fit: cover/);
assert(!/style-preview\.svg/.test(gallery + picker + cache));


const vm = require('node:vm');
for (const query of ['?style=prisma', '?bm=vectormap.prisma', '?style=gta', '']) {
  const isPrisma = query.includes('prisma');
  const root = {dataset: {leftBasemapId: 'vectormap.light'}};
  const window = {location: {search: query, hash: ''}};
  vm.runInNewContext(app.match(/<script>\s*const params = new URLSearchParams[\s\S]+?<\/script>/)[0]
    .replace(/^<script>|<\/script>$/g, ''), {
    URLSearchParams, window, document: {getElementById: () => root}
  });
  assert.equal(window.vectormapCompareConfig.normalStyleUrl,
    isPrisma ? '../../styles/ch.vectormap.prisma.json' : undefined);
  assert.equal(window.vectormapBasemapControlConfig.initialNormalBasemapId,
    'vectormap.' + (isPrisma ? 'prisma' : query ? 'gta' : 'light'));
  vm.runInNewContext(read('assets/js/modules/url-state.js'), {window, URLSearchParams});
  const state = window.vectormapModules.urlState;
  const selection = 'gml:example-building';
  const share = state.serialize({style: isPrisma ? 'prisma' : query ? 'gta' : null,
    mode: 'normal', threeD: {buildings: true, vegetation: false, building: selection}});
  assert.equal(share.get('style'), isPrisma ? 'prisma' : query ? 'gta' : null);
  assert.equal(state.parse('?' + share).threeD.building, selection);
  assert.equal(state.parse('?' + share).threeD.vegetation, false);
}
console.log('Prisma: style, relief, depth colours, attribution, application assets and links checked.');

// Prisma uses a tilted default, not an override of a shared view.
{
  const window = { location: { hash: "" } };
  vm.runInNewContext(read('assets/js/modules/url-state.js'), {window, URLSearchParams});
  const state = window.vectormapModules.urlState;
  const startup = search => state.prismaStartup(state.parse(search));
  for (const query of ['?style=prisma', '?bm=vectormap.prisma', '?style=prisma&lng=8&lat=47&z=17']) {
    assert.equal(startup(query).pitch, 48);
    assert(startup(query).threeD);
  }
  assert.equal(startup('?style=prisma&3d=0').threeD, null);
  assert.equal(startup('?style=prisma&mode=normal&lng=8&lat=47&z=17&pt=0').threeD, null);
  const explicit = startup('?style=prisma&3d=1&pt=0&3dt=0&bldg=gml:kept');
  assert.equal(explicit.pitch, 0);
  assert.equal(explicit.threeD.vegetation, false);
  assert.equal(explicit.threeD.building, 'gml:kept');
  assert.equal(startup('?style=prisma&3d=1&pt=27&3db=0').pitch, 27);
  window.location.hash = '#17/47/8/25/31';
  assert.equal(startup('?style=prisma').pitch, 31);
  assert.equal(state.serialize({style: 'prisma', mode: 'normal', threeD: null}).get('3d'), '0');
  assert.equal(state.serialize({style: 'gta', mode: 'normal', threeD: null}).has('3d'), false);
  assert.equal(state.serialize({style: 'prisma', mode: 'split', threeD: null}).has('3d'), false);
}
