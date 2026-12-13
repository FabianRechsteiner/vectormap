const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('assets/js/modules/three-d-control.js','utf8')
  .replace(/await import\(new URL\('\.\/basemap-3d\.mjs', moduleUrl\)\.href\)/,'stub');
const terrainRequests = [];
let factory;
const stub = {
  arrangePrisma3DLabels() {return null;},
  installBasemap3D(map,options) {
    terrainRequests.push(options.terrainSource);
    map.setTerrain({source:options.terrainSource});
    return {dispose(){},setEnabled(){}};
  }
};
const window = {vectormapModules:{baseMap:{registerControl(c){factory=c.create;} }}};
vm.runInNewContext(code,{stub,window,document:{currentScript:{src:'https://example.invalid/three-d-control.js'}}});
assert.equal(typeof factory,'function');
async function scenario(city) {
  const shade='vm-relief-shading';
  const sources = new Set(city ? ['vm-relief'] : []);
  const layers = [{id:'water',type:'fill'},...(city?[{id:shade,source:'vm-relief',type:'hillshade'}]:[])];
  let terrain;
  const map = {
    getStyle:()=>({layers,metadata:city?{'vectormap:style':'stadtlandschaft'}:{}}),
    getSource:id=>sources.has(id),
    addSource:id=>{assert(!sources.has(id));sources.add(id);},
    removeSource:id=>assert(sources.delete(id)),
    getLayer:id=>layers.find(l=>l.id===id),
    addLayer:layer=>{assert(!layers.some(x=>x.id===layer.id));layers.push(layer);},
    removeLayer:id=>layers.splice(layers.findIndex(l=>l.id===id),1),
    getTerrain:()=>terrain,
    setTerrain:value=>{terrain=value;}
  };
  const control = factory();
  Object.assign(control,{map,enabled:true,revision:0,reliefVisibility:new Map(),layers:{},
    previousTerrain:null,updateStatus(){},setPanel(){throw new Error('3D attach failed');}});
  await control.attach();
  assert.equal(terrain.source,city?'vm-relief':'vm-terrain');
  assert.equal(layers.filter(l=>l.id===shade).length,1);
  assert.deepEqual([...sources],city?['vm-relief']:['vm-terrain','vm-relief']);
  control.detach();
  assert.equal(terrain,null);
  assert.deepEqual([...sources],city?['vm-relief']:[]);
  assert.equal(layers.filter(l=>l.id===shade).length,city?1:0);
}
(async ()=>{
  await scenario(true);
  await scenario(false);
  assert.deepEqual(terrainRequests,['vm-relief','vm-terrain']);
  console.log('Mapterhorn: Prisma uses and retains one shared DEM and hillshade; legacy 3D control still works.');
})().catch(error=>{console.error(error);process.exitCode=1;});
