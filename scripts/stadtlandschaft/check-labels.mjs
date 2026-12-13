import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {arrangePrisma3DLabels} from '../../assets/js/modules/prisma-3d-labels.mjs';

const style = JSON.parse(readFileSync(new URL('../../styles/ch.vectormap.stadtlandschaft.json', import.meta.url)));
const original = style.layers.map(x => x.id);
const order = [...original], entries = new Map(style.layers.map(l => [l.id, structuredClone(l)]));
const events = new Map(), images = new Map();
let pitch = 0, zoom = 16, terrain = true;
const reset = (obj, k, v) => { if (v == null) delete obj[k]; else obj[k] = structuredClone(v); };
const map = {
  moveLayer(id,before) {
    assert.notEqual(order.indexOf(id),-1);
    order.splice(order.indexOf(id),1);
    order.splice(before ? order.indexOf(before) : order.length,0,id);
  },
  addLayer(l,before) {
    assert(!entries.has(l.id));
    entries.set(l.id,structuredClone(l));
    order.splice(before ? order.indexOf(before) : order.length,0,l.id);
  },
  removeLayer(id) { entries.delete(id); order.splice(order.indexOf(id),1); },
  getLayer: id => entries.get(id),
  setFilter: (id,f) => reset(entries.get(id),'filter',f),
  setLayoutProperty: (id,k,v) => reset(entries.get(id).layout,k,v),
  setPaintProperty: (id,k,v) => reset(entries.get(id).paint,k,v),
  hasImage: id => images.has(id),
  addImage(id,image,{pixelRatio}) {
    assert.equal(image.data.length,image.width*image.height*4);
    assert.equal(pixelRatio,2);
    images.set(id,image);
  },
  removeImage: id => images.delete(id),
  getTerrain: () => terrain,
  getPitch: () => pitch,
  getZoom: () => zoom,
  on: (event,fn) => events.set(event,fn),
  off: (event,fn) => { assert.equal(events.get(event),fn); events.delete(event); }
};
const settings = arrangePrisma3DLabels(map,style.layers);
map.addLayer({id:'test-tiles',type:'custom'},settings.beforeLayer);
const idx = order.indexOf('test-tiles');
assert(order.indexOf('transportation_label') < idx);
for (const layer of style.layers.filter(x => x.type === 'symbol' && x.id !== 'transportation_label')) {
  assert(order.indexOf(layer.id) > idx, layer.id);
}
const streets = entries.get('transportation_label').filter[2];
const overlay = entries.get('vm-prisma-transport-overlay').filter[2];
assert.deepEqual(overlay, ['!in', ...streets.slice(1)]);
assert(streets.includes('primary') && streets.includes('residential') && !streets.includes('car_ferry') && !streets.includes('rail') && !streets.includes('footway'));
assert(order.indexOf('vm-prisma-transport-overlay') > idx);
assert.equal(entries.get('vm-prisma-field-label').layout.visibility,'none');
settings.syncPins();
assert.equal(images.size,0);
pitch = 48;
events.get('moveend')();
assert(images.size > 1 && images.size <= 16);
assert.equal(entries.get('place_other').layout['text-anchor'],'bottom');
assert.equal(entries.get('place_town_village').layout['text-variable-anchor'],undefined);
assert.equal(entries.get('vm-prisma-field-label').layout.visibility,'visible');
const icon = id => entries.get(id).layout['icon-image'];
for (const id of ['poi_rank1','poi_rank2','park_label','water_name_point_label',
  'Gebäudeadressen']) {
  const selected = icon(id)[2];
  assert(Array.isArray(selected) ? selected[0] === 'match' : images.has(selected), id);
}
assert.deepEqual(icon('poi_rank2')[3], style.layers.find(l => l.id==='poi_rank2').layout['icon-image']);
const pick = (expr, properties) => {
  if (!Array.isArray(expr)) return expr;
  assert.equal(expr[0],'match');
  const value = properties[expr[1][1]];
  for (let i=2;i<expr.length-1;i+=2) {
    if ([expr[i]].flat().includes(value)) return pick(expr[i+1],properties);
  }
  return pick(expr.at(-1), properties);
};
function checkPin(id, props, rgba) {
  const {data,width} = images.get(pick(icon(id)[2], props));
  for(const y of [10,41]) {
    const i=(y*width+9)*4;
    assert.deepEqual(Array.from(data.slice(i,i+4)), rgba, id);
  }
}
checkPin('poi_rank1',{subclass:'railway_station'},[255,50,50,255]);
checkPin('poi_rank1',{class:'hazard'},[139,96,37,255]);
checkPin('poi_rank2',{subclass:'bus_stop'},[255,50,50,255]);
checkPin('poi_rank2',{subclass:'ferry'},[47,134,188,255]);
checkPin('poi_rank2',{subclass:'park'},[48,48,48,255]);
checkPin('Gebäudeadressen',{},[0,0,0,255]);
checkPin('place_country',{},[145,70,145,230]);
const fieldPin = entries.get('vm-prisma-field-label').layout['icon-image'];
const fieldImage = images.get(fieldPin);
const fieldStemOffset = (10*fieldImage.width+9)*4;
assert.deepEqual(Array.from(fieldImage.data.slice(fieldStemOffset,fieldStemOffset+4)),[58,75,67,255]);

const poiOpacity = entries.get('poi_rank2').paint['icon-opacity'];
assert.equal(poiOpacity[0], 'step');
assert(!JSON.stringify(poiOpacity.slice(2)).includes('["zoom"]'));
// Every line label must keep its native text layout and paint in pitched 3D.
for (const native of style.layers.filter(l=>l.type==='symbol' && l.layout['symbol-placement']?.startsWith('line'))) {
  const actual = entries.get(native.id);
  assert.deepEqual(actual.layout,native.layout,native.id);
  assert.deepEqual(actual.paint,native.paint,native.id);
}
const ferry = entries.get('vm-prisma-transport-overlay');
const nativeTransport = style.layers.find(l=>l.id==='transportation_label');
assert.deepEqual(ferry.layout,nativeTransport.layout);
assert.deepEqual(ferry.paint,nativeTransport.paint);
assert.equal(ferry.layout['symbol-placement'],'line');
assert.equal(entries.get('transportation_label').layout['symbol-placement'],'line');
assert.equal(typeof icon('road_number'),'string');

assert.deepEqual(entries.get('vm-prisma-field-label').filter.at(-1),['==','subclass','field']);
zoom = 12;
events.get('moveend')();
assert.equal(images.size,0);
assert.equal(entries.get('vm-prisma-field-label').layout.visibility,'none');
zoom = 17;
settings.syncPins();
assert(images.size > 1 && images.size <= 16);
map.removeLayer('test-tiles');
settings.dispose();
assert.equal(events.size,0);
assert.equal(images.size,0);
assert.deepEqual(order,original);
assert.deepEqual([...entries.values()],style.layers);
console.log('Prisma: Strassennamen hinter 3D, übrige Labels vorne, Pin-Schwelle und 2D-Wiederherstellung geprüft.');
