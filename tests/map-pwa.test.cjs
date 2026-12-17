const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = join(__dirname, '..');
const read = path => readFileSync(join(root, path));
const helper = new vm.Script(read('assets/js/map-page-pwa.js').toString());
const mapHost = 'https://map.vectormap.ch';

function metadata(url) {
  const elements = [];
  const workers = [];
  const location = new URL(url);
  const window = {
    location,
    addEventListener(event, callback) {
      if (event === 'load') callback();
    }
  };
  helper.runInNewContext({
    window, URL, encodeURIComponent,
    navigator: { serviceWorker: { register(path) { workers.push(path); return Promise.resolve(); } } },
    document: {
      title: 'Vectormap Test', createElement: tag => ({ tag }),
      querySelector: () => null, head: { appendChild: element => elements.push(element) }
    }
  });
  return { elements, workers };
}

test('dedicated map origin links exactly one same-origin manifest and never registers the website worker', () => {
  for (const suffix of ['/', '/?style=prisma&z=15', '/?q=Winterthur#12/47/8']) {
    const { elements, workers } = metadata(mapHost + suffix);
    const manifests = elements.filter(el => el.rel === 'manifest');
    assert.equal(manifests.length, 1);
    assert.equal(new URL(manifests[0].href, mapHost).href, mapHost + '/assets/pwa/map.webmanifest');
    assert.equal(elements.find(el => el.rel === 'apple-touch-icon').href, '/assets/pwa/map-icon-180.png?v=3');
    assert.deepEqual(workers, []);
  }
  assert.match(read('maps/map/index.html').toString(), /<head>[\s\S]*map-page-pwa\.js\?v=map-icon-compact[\s\S]*<\/head>/);
});

test('the website launcher and legacy map examples keep their existing behavior', () => {
  assert.deepEqual(metadata('https://vectormap.ch/'), { elements: [], workers: [] });
  assert.match(read('index.html').toString(), /rel="manifest" href="manifest\.webmanifest"/);
  const demo = metadata('https://vectormap.ch/maps/search/');
  const link = demo.elements.find(el => el.rel === 'manifest');
  assert.ok(link.href.startsWith('data:application/manifest+json,'));
  assert.equal(JSON.parse(decodeURIComponent(link.href.split(',')[1])).start_url, '/maps/search/');
  assert.deepEqual(demo.workers, ['../../service-worker.js']);
});

test('manifest starts at the map root and provides correctly sized same-origin PNGs', () => {
  const manifestUrl = new URL('/assets/pwa/map.webmanifest', mapHost);
  const m = JSON.parse(read(manifestUrl.pathname.slice(1)));
  assert.equal(m.id, '/vectormap-karte');
  assert.equal(new URL(m.start_url, manifestUrl).href, mapHost + '/');
  assert.equal(new URL(m.scope, manifestUrl).href, mapHost + '/');
  assert.equal(m.display, 'standalone');
  assert.equal(m.name, 'Vectormap');
  assert.equal(m.short_name, 'Vectormap');
  const websiteManifest = JSON.parse(read('manifest.webmanifest'));
  const websiteUrl = new URL('/manifest.webmanifest', 'https://vectormap.ch');
  assert.notEqual(new URL(m.id, manifestUrl).href, new URL(websiteManifest.id ?? websiteManifest.start_url, websiteUrl).href);
  assert.deepEqual(m.icons.map(i => [i.sizes, i.purpose]), [
    ['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']
  ]);
  for (const icon of [...m.icons, { src: 'map-icon-180.png', sizes: '180x180' }]) {
    const url = new URL(icon.src, manifestUrl);
    assert.equal(url.origin, mapHost);
    const png = read(url.pathname.slice(1));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
});
