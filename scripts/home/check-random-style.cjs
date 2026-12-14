const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const homepage = readFileSync('index.html', 'utf8');
const script = readFileSync('assets/js/home-map.js', 'utf8');
const cache = readFileSync('service-worker.js', 'utf8');
const key = 'assets/js/home-map.js?v=27';
assert(homepage.includes(key) && cache.includes(key));
assert(homepage.includes('three-d-control.js?v=home-prisma') && cache.includes('three-d-control.js?v=home-prisma'));
const importMap = html => JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
assert.deepEqual(importMap(homepage), importMap(readFileSync('maps/map/index.html','utf8')));
assert(homepage.includes(importMap(homepage).imports['maplibre-gl']));
const keys = ['light', 'gta', 'prisma'];
assert.deepEqual([...homepage.matchAll(/data-home-style="([^"]+)"/g)].map(m => m[1]), keys);
assert.deepEqual([...homepage.matchAll(/data-preview-style="([^"]+)"/g)].map(m => m[1]), ['light', 'gta']);

function element(data = {}) {
  const attributes = new Map();
  return {
    dataset: data,
    setAttribute: (k, v) => attributes.set(k, v),
    getAttribute: k => attributes.get(k),
    addEventListener(k, fn) { this[k] = fn; }
  };
}
function switchable() { return {enable(){},disable(){}}; }
function map() {
  return {scrollZoom:switchable(),dragPan:switchable(),touchZoomRotate:switchable(),
    doubleClickZoom:switchable(),loaded:()=>true,setStyle(style){this.selected=style;},
    jumpTo(view){this.pitch=view.pitch;this.bearing=view.bearing;}};
}
async function check(random, initial, failStart = false) {
  const hero = map(), comparison = map(), calls = [];
  const lifecycle = [];
  const nodes = Object.fromEntries(['home-map-status','home-map-activate','home-map-link',
    'header-map-link','style-map-status'].map(id => [id, element()]));
  const buttons = keys.map(homeStyle => element({homeStyle}));
  const previews = keys.slice(0, 2).map(previewStyle => element({previewStyle}));
  const document = {
    baseURI:'https://www.example.com/',getElementById:id=>nodes[id],
    querySelectorAll: selector=>selector.includes('home') ? buttons : previews
  };
  const math = Object.create(Math);
  const picks = [0.65, random];
  math.random = () => picks.shift();
  let pending;
  let failManual = false;
  const window = {
    matchMedia:()=>({matches:false}),requestIdleCallback(fn){pending=fn();},
    vectormapModules:{threeDState:{
      restore(map, state, automatic) { assert.equal(map,hero); assert(automatic); map.active3D=true; lifecycle.push('on'); },
      deactivateDefault(map, moveCamera) { assert.equal(map,hero); assert.equal(moveCamera,false); map.active3D=false; lifecycle.push('off'); }
    },baseMap:{
      async createMap(options) {
        calls.push(options);
        if (options.container === 'style-map') return comparison;
        if (failStart && options.styleUrl.includes('prisma')) return null;
        hero.pitch=options.pitch; hero.bearing=options.bearing;
        return hero;
      },
      async loadStyle(url) { return failManual ? null : url; },
      async loadScript(){}
    }}
  };
  vm.runInNewContext(script,{window,document,Math:math,URL,console:{error(){}}});
  await pending;
  const style = s => 'styles/ch.vectormap.' + (s === 'light' ? 'lightbasemap' : s) + '.json';
  const selected = s => {
    assert.deepEqual(buttons.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.homeStyle), [s]);
    assert.equal(nodes['header-map-link'].href, nodes['home-map-link'].href);
    assert.equal(nodes['home-map-link'].href,'maps/map/' + (s === 'light' ? '' : '?style=' + s));
  };
  assert.equal(calls[0].styleUrl,style(initial));
  assert(calls[0].zoom < 15);
  if (failStart) assert.equal(calls[1].styleUrl,style('light'));
  assert.equal(calls.at(-1).styleUrl,style('light'));
  assert.deepEqual(calls.at(-1).center,calls[0].center);
  const actual = failStart ? 'light' : initial;
  selected(actual);
  assert.equal(Boolean(hero.active3D),actual==='prisma');
  assert.equal(hero.pitch,actual==='prisma'?48:0);
  assert.equal(hero.bearing,actual==='prisma'?-24:0);
  const next = actual === 'prisma' ? 'light' : 'prisma';
  buttons.find(b=>b.dataset.homeStyle===next).click();
  await new Promise(setImmediate);
  selected(next);
  assert.equal(hero.selected,style(next));
  assert.equal(comparison.selected,undefined);
  assert.deepEqual(lifecycle,actual==='prisma'?['on','off']:['on']);
  assert.equal(Boolean(hero.active3D),next==='prisma');
  assert.equal(hero.pitch,next==='prisma'?48:0);
  assert.equal(hero.bearing,next==='prisma'?-24:0);
  failManual = true;
  buttons.find(b=>b.dataset.homeStyle===actual).click();
  await new Promise(setImmediate);
  selected(next);
  assert.equal(Boolean(hero.active3D), next==='prisma');
}

Promise.all([check(0,'light'), check(0.4,'gta'), check(0.99,'prisma'), check(0.99,'prisma',true)])
  .then(()=>console.log('Homepage: three local styles, preserved comparison, switching, links and failure fallback checked.'))
  .catch(error=>{console.error(error);process.exitCode=1;});
