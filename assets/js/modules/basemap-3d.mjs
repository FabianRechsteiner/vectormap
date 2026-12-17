import { buildingThemes } from './building-themes.mjs?v=height-range';
import { inspectBuildings } from "./building-inspector.mjs?v=height-range";
export { arrangePrisma3DLabels } from "./prisma-3d-labels.mjs";

export const sources3D = Object.freeze({
  buildings: { zoom: 14, title: 'Gebäude', errorTarget: 18, heightMode: 'orthometric-ecef', url: 'https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json' },
  vegetation: { zoom: 15, title: 'Vegetation', errorTarget: 4, heightMode: 'orthometric-ecef', url: 'https://3d.geo.admin.ch/ch.swisstopo.vegetation.3d/v1/tileset.json' }
});

/** Attach to an already loaded map using the accompanying style. Reattach after setStyle(). */
export function installBasemap3D(map, { status = () => {}, minPitch = 15, tilesets = sources3D, onState = () => {},
  managerOptions, initialBuilding, onBuildingSelection, buildingTheme = null,
  terrainSource = 'vm-terrain', beforeLayer, loadRenderer = () => import('maplibre-gl-three') } = {}) {
  const managers = new Map();
  const starting = new Map();
  let rendererModule;
  const active = new Map();
  const enabled = Object.fromEntries(Object.keys(tilesets).map(key => [key, true]));
  let terrain = true, gone = false, generation = 0;
  // MapLibre symbols do not depth-test against Three.js geometry. Draw
  // models before an optional foreground label block, otherwise last.
  const beforeId = beforeLayer;
  const inspector = tilesets.buildings ? inspectBuildings(map, () => active.get("buildings"), onBuildingSelection) : null;
  if (initialBuilding) inspector?.restore(initialBuilding);
  const clear = (key, resetting = false) => {
    const entry = active.get(key);
    if (!entry) return;
    if (key === "buildings" && !resetting) inspector?.clear();
    entry.theme?.dispose();
    active.delete(key);
    if (!entry.layer.isDestroyed()) entry.layer.destroy();
  };
  function ensureManager(mode) {
    if (managers.has(mode)) return Promise.resolve(managers.get(mode));
    if (!starting.has(mode)) {
      const promise = (async () => {
        const { ThreeDManager } = await (rendererModule ??= loadRenderer().catch(error => {
          rendererModule = undefined;
          throw error;
        }));
        if (gone) return;
        const options = mode === 'orthometric-ecef'
          ? {...managerOptions, verticalDatum: {...managerOptions?.verticalDatum, enabled:false}}
          : managerOptions;
        const candidate = new ThreeDManager(options);
        try { await candidate.init(); } catch (error) { candidate.destroy(); throw error; }
        if (gone) { candidate.destroy(); return; }
        managers.set(mode, candidate);
        return candidate;
      })().finally(() => starting.delete(mode));
      starting.set(mode, promise);
    }
    return starting.get(mode);
  }
  async function sync() {
    const current = ++generation;
    const pitch = map.getPitch();
    const zoom = map.getZoom();
    const requested = Object.keys(tilesets).filter(key =>
      terrain && enabled[key] && zoom >= tilesets[key].zoom && pitch >= minPitch);
    for (const [key, data] of Object.entries(tilesets)) {
      if (requested.includes(key)) continue;
      clear(key);
      onState(key, !enabled[key] ? 'Ausgeschaltet' : !terrain || pitch < minPitch
        ? 'Karte neigen' : 'Ab Zoom ' + data.zoom);
    }
    for (const key of requested) if (!active.has(key)) onState(key, '3D-Renderer wird gestartet …');
    if (!requested.length || gone) return;
    await Promise.all(requested.map(async key => {
      if (active.has(key)) return;
      const data = tilesets[key];
      const mode = data.heightMode === 'orthometric-ecef' ? 'orthometric-ecef' : 'ellipsoidal-ecef';
      let manager;
      try {
        manager = await ensureManager(mode);
      } catch (error) {
        if (!gone && current === generation) {
          onState(key, 'Start fehlgeschlagen');
          status(data.title + ': ' + (error?.message ?? error), error);
        }
        return;
      }
      if (!manager || gone || current !== generation || active.has(key)) return;
      try {
        const layer = manager.createLayer({ id: 'vm-3d-' + key, separatorBefore: false, separatorAfter: false });
        const entry = {layer, theme:key === "buildings" ? buildingThemes(map) : null};
        active.set(key, entry);
        onState(key, 'Kacheln werden gesucht …');
        map.addLayer(layer, beforeId);
        void layer.load3dTiles({ tilesetUrl: data.url }).then(asset => {
          if (active.get(key) !== entry) {
            if (!asset.isDestroyed()) asset.destroy();
            return;
          }
          const renderer = asset.getTilesRenderer();
          entry.group = renderer.group;
          entry.visible = new Set([...renderer.visibleTiles].map(tile => tile.engineData?.scene).filter(Boolean));
          if (entry.theme) {
            entry.theme.set(buildingTheme,entry.visible);
            renderer.addEventListener('dispose-model', event => entry.theme.release(event.scene));
          }
          renderer.errorTarget = data.errorTarget ?? 16;
          renderer.loadSiblings = false;
          if (renderer.downloadQueue) renderer.downloadQueue.maxJobsPerOrigin = 6;
          renderer.addEventListener('load-root-tileset', () => {
            if (active.get(key) === entry) onState(key, 'Tileset verfügbar, warte auf Modelle …');
          });
          renderer.addEventListener('tile-visibility-change', event => {
            if (active.get(key) !== entry) return;
            entry.visible ??= new Set();
            if (event.visible && event.scene) {
              entry.visible.add(event.scene);
              entry.theme?.show(event.scene);
              if (key === 'buildings') inspector?.showRoot(event.scene);
            }
            else {
              entry.visible.delete(event.scene);
              if (key === "buildings") inspector?.hideRoot(event.scene);
            }
            onState(key, entry.visible.size ? 'Modelle im Ausschnitt' : 'Keine Modelle im Ausschnitt');
          });
          if (key === 'buildings') for (const root of entry.visible) inspector?.showRoot(root);
          renderer.addEventListener('load-error', event => {
            if (active.get(key) !== entry) return;
            if (!entry.visible?.size) onState(key, 'Kachelladefehler');
            status(data.title + ': ' + (event.error?.message ?? 'Eine 3D-Kachel konnte nicht geladen werden.'), event.error);
          });
        }).catch(error => {
          if (active.get(key) !== entry) return;
          clear(key);
          onState(key, 'Kachelladefehler');
          status(data.title + ': ' + (error?.message ?? error), error);
        });
      } catch (error) {
        clear(key);
        onState(key, 'Layerfehler');
        status(data.title + ': ' + (error?.message ?? error), error);
      }
    }));
  }
  function setTerrain(on) {
    terrain = Boolean(on);
    map.setTerrain(terrain ? { source: terrainSource, exaggeration: 1 } : null);
    void sync();
  }
  function dispose() {
    if (gone) return;
    gone = true;
    generation++;
    map.off('moveend', sync);
    map.off('remove', dispose);
    inspector?.destroy();
    for (const key of active.keys()) clear(key,true);
    for (const manager of managers.values()) manager.destroy();
    managers.clear();
  }
  map.on('moveend', sync);
  map.on('remove', dispose);
  setTerrain(true);
  return {
    beforeId,
    getManager(mode = 'ellipsoidal-ecef') { return managers.get(mode); },
    setTerrain,
    restoreBuilding(id) { inspector?.restore(id); },
    setBuildingTheme(next) {
      buildingTheme = next;
      const entry = active.get('buildings');
      if (!entry?.theme) return;
      entry.theme.set(next,entry.visible);
      inspector?.themeChanged();
    },
    setEnabled(key, on) {
      if (!Object.hasOwn(tilesets, key)) throw new Error('Unbekannter 3D-Layer: ' + key);
      enabled[key] = Boolean(on);
      if (key === 'buildings' && !enabled[key] && !active.has(key)) inspector?.clear();
      void sync();
    },
    dispose
  };
}

