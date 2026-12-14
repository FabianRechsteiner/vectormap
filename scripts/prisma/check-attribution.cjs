const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");

class Element {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.childNodes = [];
    this.attributes = new Map();
  }
  setAttribute(name, val) { this.attributes.set(name, val); }
  hasAttribute(name) { return this.attributes.has(name); }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get firstElementChild() { return this.children[0]; }
  get firstChild() { return this.childNodes[0]; }
  get textContent() { return this.childNodes.map(n => n.textContent).join(""); }
  set textContent(value) { this.replaceChildren(value); }
  append(...items) {
    this.childNodes.push(...items.map(n => typeof n === "string" ? {nodeType: 3, textContent: n} : n));
  }
  replaceChildren(...items) { this.childNodes = []; this.append(...items); }
}
const doc = {createElement(tag) { return new Element(tag); }};
const anchor = (label, href) => Object.assign(doc.createElement("a"), {href, textContent: label});
const inner = doc.createElement("div");
const details = {querySelector: selector => selector === ".maplibregl-ctrl-attrib-inner" ? inner : null};
let notify;
let disconnected = false;
let removed = false;
const window = {};
runInNewContext(readFileSync("assets/js/modules/compact-attribution.js", "utf8"), {
  window, URL,
  MutationObserver: class {
    constructor(callback) { notify = callback; }
    observe(target, options) { assert.equal(target, inner); assert.equal(options.childList, true); }
    disconnect() { disconnected = true; }
  }
});
const control = window.vectormapCompactAttribution({
  AttributionControl: class {
    constructor(options) { assert.equal(options.compact, true); }
    onAdd() { return details; }
    onRemove() { removed = true; }
  }
});

const unknown = anchor("© Beispiel-Luftbilder", "https://example.org/credits");
inner.append("© swisstopo, © Vectormap | © swisstopo, © BFS / GEOSTAT, © vectormap | ",
  anchor("© Mapterhorn", "https://mapterhorn.com/attribution/"), " | ",
  anchor("3D: © swisstopo", "https://docs.geo.admin.ch/visualize-data/3d-tiles.html"), " | ", unknown);
assert.equal(control.onAdd({}), details);
assert.equal(inner.textContent, "© swisstopo · © Vectormap · © BFS / GEOSTAT · © Mapterhorn · © Beispiel-Luftbilder");
const row = inner.firstElementChild;
notify();
assert.equal(inner.firstElementChild, row); // Observer cannot loop on its own change.
assert.equal(row.children.at(-1), unknown);
for (const link of row.children) assert.match(link.href, /^https:\/\//);

inner.replaceChildren(anchor("© vectormap", "https://vectormap.ch/"), ", ",
  anchor("geodienste.ch", "https://geodienste.ch/terms-of-use"), " | ",
  anchor("© Mapterhorn", "https://mapterhorn.com/attribution/"), " | ",
  anchor("© swisstopo", "https://www.swisstopo.admin.ch/de/hoehenmodell-swissbathy3d"));
notify();
assert.equal(inner.textContent, "© Vectormap · geodienste.ch · © Mapterhorn · © swisstopo");

const misleading = anchor("© swisstopo", "https://swisstopo.admin.ch.example.org/source");
inner.replaceChildren(misleading, " | © Cartography, Inc.");
notify();
assert.equal(inner.firstElementChild, misleading);
assert.equal(inner.textContent, "© swisstopo | © Cartography, Inc.");
control.onRemove();
assert(disconnected && removed);
console.log("Linked, deduplicated Prisma/GTA credits; preserves external credits and handles style changes.");
