(() => {
  const modules = window.vectormapModules;
  const baseMap = modules?.baseMap;
  if (!baseMap?.registerControl || modules.threeDControlRegistered) return;
  modules.threeDControlRegistered = true;
  const controlsByMap = new WeakMap();
  modules.threeDState = {
    getForegroundLayer(map) {
      const control = controlsByMap.get(map);
      return control?.enabled ? control.prismaLabels?.beforeLayer : undefined;
    },
    get(map) {
      const control = controlsByMap.get(map);
      return control?.enabled ? { ...control.layers, building: control.selectedBuilding } : null;
    },
    activateDefault(map) {
      const control = controlsByMap.get(map);
      if (control && !control.enabled) control.setEnabled(true, true, true);
    },
    deactivateDefault(map, moveCamera = true) {
      const control = controlsByMap.get(map);
      if (control?.automatic) control.setEnabled(false, moveCamera);
    },
    restore(map, state, automatic = false) {
      const control = controlsByMap.get(map);
      if (control && state) control.restore(state, automatic);
    }
  };
  const notifyChange = () => window.dispatchEvent(new CustomEvent('vectormap:3d-change'));

  const moduleUrl = document.currentScript.src;
  const TERRAIN = 'vm-terrain';
  const RELIEF = 'vm-relief';
  const HILLSHADE = 'vm-relief-shading';
  const source = maxzoom => ({
    type: 'raster-dem', url: 'https://tiles.mapterhorn.com/tilejson.json',
    encoding: 'terrarium', tileSize: 512, maxzoom,
    attribution: '<a href="https://mapterhorn.com/attribution/">© Mapterhorn</a> | <a href="https://docs.geo.admin.ch/visualize-data/3d-tiles.html">© swisstopo</a>'
  });
  const dependencies = [
    'https://cdn.jsdelivr.net/npm/proj4@2.22.0/dist/proj4.js',
    'https://cdn.jsdelivr.net/npm/geotiff@3.0.5/dist-browser/geotiff.js'
  ];
  let rendererPromise;
  const loadRenderer = () => {
    if (!rendererPromise) {
      rendererPromise = Promise.all(dependencies.map(baseMap.loadScript))
        .then(() => import('maplibre-gl-three'))
        .catch(error => { rendererPromise = undefined; throw error; });
    }
    return rendererPromise;
  };

  class ThreeDControl {
    constructor(homePreview = false) {
      this.homePreview = homePreview;
    }

    onAdd(map) {
      this.map = map;
      controlsByMap.set(map,this);
      this.layers = { buildings: true, vegetation: true };
      this.enabled = false;
      this.selectedBuilding = null;
      this.revision = 0;
      this.events = new AbortController();
      this.reliefVisibility = new Map();
      this.root = map.getContainer().closest('[data-mode]');
      this.container = document.createElement('div');
      this.container.className = 'maplibregl-ctrl vectormap-3d-control';
      if (this.homePreview) this.container.style.display = 'none';
      this.container.innerHTML = `
        <div class="maplibregl-ctrl-group">
          <button type="button" class="maplibregl-ctrl-icon vm-3d-toggle" aria-label="3D-Modus" title="3D-Modus" aria-pressed="false">
            <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z M4 7.5l8 4.5 8-4.5 M12 12v9"/></svg>
          </button>
          <button type="button" class="maplibregl-ctrl-icon vm-3d-options" aria-label="3D-Optionen" title="3D-Optionen" aria-expanded="false" aria-controls="vm-3d-settings" hidden>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>
          </button>
        </div>
        <section id="vm-3d-settings" class="vm-3d-settings" aria-label="3D-Optionen" hidden>
          <strong>3D-Darstellung</strong>
          <label><input type="checkbox" data-tileset="buildings" checked> Gebäude</label>
          <label><input type="checkbox" data-tileset="vegetation" checked> Bäume</label>
          <small class="vm-3d-status" aria-live="polite"></small>
        </section>`;

      this.toggle = this.container.querySelector('.vm-3d-toggle');
      this.options = this.container.querySelector('.vm-3d-options');
      this.panel = this.container.querySelector('.vm-3d-settings');
      this.status = this.container.querySelector('.vm-3d-status');
      const listen = (el, type, fn) => el.addEventListener(type, fn, { signal: this.events.signal });
      listen(this.toggle, 'click', () => {
        this.setEnabled(!this.enabled);
        if (this.enabled && matchMedia('(hover: none)').matches) this.setPanel(true);
      });
      listen(this.options, 'click', () => this.setPanel(this.panel.hidden));
      listen(this.container, 'pointerenter', event => {
        if (event.pointerType === 'mouse' && this.enabled) this.setPanel(true);
      });
      listen(this.container, 'pointerleave', event => {
        if (event.pointerType === 'mouse' && !this.panel.contains(document.activeElement) && document.activeElement !== this.options) this.setPanel(false);
      });
      listen(this.container, 'focusout', event => {
        if (!this.container.contains(event.relatedTarget) && !this.container.matches(':hover')) this.setPanel(false);
      });
      listen(this.container, 'keydown', event => {
        if (event.key === 'Escape' && !this.panel.hidden) {
          this.options.focus();
          this.setPanel(false);
          event.stopPropagation();
        }
      });
      listen(document, 'pointerdown', event => {
        if (!this.container.contains(event.target)) this.setPanel(false);
      });
      listen(this.panel, 'change', event => {
        const key = event.target.dataset.tileset;
        if (!Object.hasOwn(this.layers, key)) return;
        this.layers[key] = event.target.checked;
        this.engine?.setEnabled(key, this.layers[key]);
        if (key === 'buildings' && !this.layers[key]) this.selectedBuilding = null;
        notifyChange();
      });

      this.onStyle = () => {
        if (!this.enabled) return;
        this.engine?.dispose();
        this.engine = null;
        this.prismaLabels?.dispose(false);
        this.prismaLabels = null;
        this.ownsRelief = false;
        this.activeTerrainSource = null;
        this.reliefVisibility.clear();
        this.previousTerrain = map.getTerrain();
        void this.attach();
      };
      this.onMove = () => this.updateStatus();
      map.on('style.load', this.onStyle);
      map.on('moveend', this.onMove);
      if (this.root) {
        // Do not stream 3D Tiles on the hidden single map during comparisons.
        this.modeObserver = new MutationObserver(() => {
          if (this.root.dataset.mode !== 'normal' && this.enabled) this.setEnabled(false, false);
        });
        this.modeObserver.observe(this.root, { attributes: true, attributeFilter: ['data-mode'] });
      }
      return this.container;
    }

    restore(state, automatic) {
      this.selectedBuilding = state.buildings === false ? null : state.building ?? null;
      for (const input of this.panel.querySelectorAll('[data-tileset]')) {
        const key = input.dataset.tileset;
        this.layers[key] = input.checked = state[key] !== false;
        this.engine?.setEnabled(key,this.layers[key]);
      }
      // The link already contains the requested camera; activation must not change it.
      if (!this.enabled) this.setEnabled(true, false, automatic);
      else {
        this.engine?.restoreBuilding(this.selectedBuilding);
        notifyChange();
      }
    }

    setPanel(open) {
      this.panel.hidden = !open;
      this.options.setAttribute('aria-expanded', String(open));
      this.updateStatus();
    }

    updateStatus() {
      if (this.error || !this.enabled) return;
      const zoom = this.map.getZoom();
      this.status.textContent = zoom < 14 ? 'Hineinzoomen für Gebäude und Bäume.' :
        zoom < 15 && this.layers.vegetation ? 'Bäume erscheinen ab Zoom 15.' : '';
    }

    setEnabled(on, moveCamera = true, automatic = false) {
      this.automatic = on && automatic;
      this.enabled = on;
      this.toggle.setAttribute('aria-pressed', String(on));
      this.options.hidden = !on;
      this.error = false;
      this.status.textContent = '';
      if (on) {
        this.previousPitch = this.map.getPitch();
        this.previousTerrain = this.map.getTerrain();
        if (this.homePreview ? this.map.isStyleLoaded() : this.map.getStyle()?.layers) void this.attach();
        if (moveCamera && this.previousPitch < 40) this.map.easeTo({ pitch: 48, duration: 450 });
        this.updateStatus();
      } else {
        this.selectedBuilding = null;
        this.setPanel(false);
        this.detach();
        if (moveCamera) this.map.easeTo({ pitch: this.previousPitch, duration: 380 });
      }
      notifyChange();
    }

    async attach() {
      const current = ++this.revision;
      const map = this.map;
      try {
        const { installBasemap3D, arrangePrisma3DLabels, sources3D } = await import(new URL('./basemap-3d.mjs', moduleUrl).href);
        if (current !== this.revision || !this.enabled) return;
        const style = map.getStyle();
        const layers = style.layers;
        const isPrisma = style.metadata?.["vectormap:style"] === "prisma";
        const styleRelief = isPrisma && map.getLayer(HILLSHADE) && map.getSource(RELIEF);
        const terrainSource = styleRelief ? RELIEF : TERRAIN;
        this.activeTerrainSource = terrainSource;
        this.ownsRelief = !styleRelief;
        if (!map.getSource(terrainSource)) map.addSource(terrainSource, source(17));
        if (this.ownsRelief && !map.getSource(RELIEF)) map.addSource(RELIEF, source(14));
        for (const layer of layers) {
          if (layer.source !== 'relief_v1.0.0') continue;
          this.reliefVisibility.set(layer.id, layer.layout?.visibility ?? 'visible');
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        }
        if (!map.getLayer(HILLSHADE)) map.addLayer({
          id: HILLSHADE, type: 'hillshade', source: RELIEF,
          paint: isPrisma ? { 'hillshade-exaggeration': 0.33, 'hillshade-shadow-color': '#3d5362',
            'hillshade-highlight-color': '#f7f4e9', 'hillshade-accent-color': '#7b847e', 'hillshade-illumination-direction': 315 }
            : { 'hillshade-exaggeration': 0.26, 'hillshade-shadow-color': '#566054',
              'hillshade-highlight-color': '#fffdf3', 'hillshade-accent-color': '#708071' }
        }, (isPrisma ? layers.find(layer => layer.id === "water") : null)?.id ?? layers.find(layer => ['line', 'symbol'].includes(layer.type))?.id);
        if (isPrisma) this.prismaLabels = arrangePrisma3DLabels(map, layers);
        this.engine = installBasemap3D(map, {
          loadRenderer,
          ...(this.homePreview ? { tilesets: { ...sources3D,
            vegetation: { ...sources3D.vegetation, zoom: 14.75 } } } : {}),
          beforeLayer: this.prismaLabels?.beforeLayer,
          terrainSource,
          initialBuilding: this.selectedBuilding,
          onBuildingSelection: id => {
            if (this.selectedBuilding !== id) {
              this.selectedBuilding = id;
              notifyChange();
            }
          },
          status: (message, error) => {
            this.error = true;
            this.status.textContent = 'Ein Teil der 3D-Daten ist gerade nicht verfügbar.';
            console.warn('Vectormap 3D:', message, error);
          }
        });
        this.prismaLabels?.syncPins();
        for (const [key, visible] of Object.entries(this.layers)) this.engine.setEnabled(key, visible);
        this.updateStatus();
      } catch (error) {
        if (current !== this.revision) return;
        this.detach();
        this.error = true;
        this.status.textContent = 'Die 3D-Ansicht konnte nicht geladen werden.';
        this.setPanel(true);
        console.warn('Vectormap 3D:', error);
      }
    }

    detach() {
      ++this.revision;
      this.engine?.dispose();
      this.engine = null;
      this.prismaLabels?.dispose();
      this.prismaLabels = null;
      const map = this.map;
      if (this.activeTerrainSource && map.getTerrain()?.source === this.activeTerrainSource)
        map.setTerrain(this.previousTerrain || null);
      this.activeTerrainSource = null;
      if (this.ownsRelief && map.getLayer(HILLSHADE)) map.removeLayer(HILLSHADE);
      for (const [id, visibility] of this.reliefVisibility) {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visibility);
      }
      this.reliefVisibility.clear();
      if (map.getSource(TERRAIN)) map.removeSource(TERRAIN);
      if (this.ownsRelief && map.getSource(RELIEF)) map.removeSource(RELIEF);
      this.ownsRelief = false;
    }

    onRemove() {
      controlsByMap.delete(this.map);
      this.enabled = false;
      this.events.abort();
      this.modeObserver?.disconnect();
      this.map.off('style.load', this.onStyle);
      this.map.off('moveend', this.onMove);
      this.detach();
      this.container.remove();
    }
  }

  baseMap.registerControl({
    id: 'three-d',
    key: 'threeD',
    position: 'top-right',
    applyTo: map => map.getContainer().id === 'normalMap' ||
      (window.vectormapThreeDConfig?.homePreview === true && map.getContainer().id === 'home-map'),
    create: map => new ThreeDControl(map?.getContainer().id === 'home-map')
  });
})();
