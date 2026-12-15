const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(file, 'utf8');
const document = {getElementById:()=>null,createElement:()=>({}),head:{appendChild(){}}};
const window = {location:{href:'https://vectormap.ch/maps/map/',search:''},setTimeout(){},addEventListener(){},
  vectormapModules:{baseMap:{registerControl(){}},maps:[]}};
vm.runInNewContext(read('assets/js/modules/ogc-control.js'), {window,document,URL,URLSearchParams,CustomEvent:class{},console:{warn(){}}});
const state = window.vectormapModules.ogcState;
const template = {version:8,sources:{base:{type:'vector',url:'https://test.invalid/tiles.json'}},
  layers:[{id:'background',type:'background'},{id:'roads',type:'line',source:'base'}]};
state.overlays=[
  {id:'a',serviceType:'WMS',capabilitiesUrl:'https://test.invalid/wms',layerId:'a',
    opacity:0.35,visible:true,targetContainerIds:['normalMap']},
  {id:'b',serviceType:'WMTS',capabilitiesUrl:'https://test.invalid/wmts',layerId:'b',
    tileTemplate:'https://test.invalid/{z}/{x}/{y}',opacity:0.67,visible:false,targetContainerIds:['normalMap']},
  {id:'c',serviceType:'WMS',capabilitiesUrl:'https://test.invalid/wms',layerId:'c',
    opacity:1,visible:true,targetContainerIds:['after']}
];
const transform=id=>state.transformBasemapStyle(id,template);
const ids=s=>Array.from(s.layers,l=>l.id);
const normal=transform('normalMap');
assert.deepEqual(ids(normal),['background','roads','ogc-lyr-b','ogc-lyr-a']);
assert.deepEqual(ids(transform('after')),['background','roads','ogc-lyr-c']);
assert.equal(transform('before'),template);
assert.equal(normal.layers[2].layout.visibility,'none');
assert.equal(normal.layers[3].paint['raster-opacity'],0.35);
assert(normal.sources['ogc-src-a'].tiles[0].includes('LAYERS=a'));
assert.equal(normal.sources['ogc-src-b'].tiles[0],'https://test.invalid/{z}/{x}/{y}');
assert.deepEqual(ids(state.transformBasemapStyle('normalMap',normal)),ids(normal));
assert.deepEqual(ids(template),['background','roads']);
state.overlays.push({id:"invalid",serviceType:"WMTS",tileTemplate:{},targetContainerIds:["normalMap"]});
assert.deepEqual(ids(transform('normalMap')),ids(normal));
state.overlays.splice(0,1);
assert.deepEqual(ids(transform('normalMap')),['background','roads','ogc-lyr-b']);
for(const file of ['assets/js/modules/base-map.js','assets/js/modules/ogc-control.js']){
  const tagged=file+(file.endsWith('base-map.js')?'?v=ogc-style-order':'?v=ogc-3d-order');
  assert(read('maps/map/index.html').includes(tagged) && read('service-worker.js').includes(tagged));
}
console.log('OGC: WMS/WMTS ordering, target maps, state and cache verified.');
