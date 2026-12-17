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
  // Centre next to the 3D button, then clamp between the map's usable edges.
  function panelOffset(anchorTop, anchorHeight, height, top, bottom) {
    return Math.max(top, Math.min(anchorTop + (anchorHeight - height) / 2, bottom - height)) - anchorTop;
  }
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
  let rendererPromise, themeControlSequence = 0;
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
      this.buildingTheme = { id:'standard', classes:[], minimum:null, maximum:null };
      this.selectedBuilding = null;
      this.revision = 0;
      this.events = new AbortController();
      this.reliefVisibility = new Map();
      this.root = map.getContainer().closest('[data-mode]');
      this.container = document.createElement('div');
      this.container.className = 'maplibregl-ctrl vectormap-3d-control';
      if (this.homePreview) this.container.style.display = 'none';
      const themeErrorId = 'vm-height-error-' + ++themeControlSequence;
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
          <div class="vm-3d-layer-switches">
            <label><input type="checkbox" data-tileset="buildings" checked> Gebäude</label>
            <label><input type="checkbox" data-tileset="vegetation" checked> Bäume</label>
          </div>
          <div class="vm-building-theme" hidden>
            <label class="vm-theme-mode">Gebäudestil <select aria-label="Gebäudestil"><option value="standard">Standard</option></select></label>
            <div class="vm-theme-filter" hidden>
              <div class="vm-height-compare">
                <div class="vm-height-range" role="group" aria-label="Höhenbereich in Metern">
                  <label class="vm-height-end"><input type="text" inputmode="decimal" data-limit-value="maximum" aria-label="Maximale Höhe in Metern, inklusive" aria-describedby="${themeErrorId}" placeholder="∞"><span aria-hidden="true">m</span></label>
                  <div class="vm-height-rail">
                    <input type="range" data-limit-slider="maximum" min="1" max="101" value="101" aria-orientation="vertical" aria-label="Maximale Höhe in Metern, inklusive">
                    <input type="range" data-limit-slider="minimum" min="0" max="100" value="0" aria-orientation="vertical" aria-label="Minimale Höhe in Metern, exklusiv">
                    <div class="vm-height-stem" aria-hidden="true">
                      <span class="vm-height-band"></span>
                      <span class="vm-height-thumb" data-limit-thumb="maximum"></span>
                      <span class="vm-height-thumb" data-limit-thumb="minimum"></span>
                    </div>
                  </div>
                  <label class="vm-height-end"><input type="text" inputmode="decimal" data-limit-value="minimum" aria-label="Minimale Höhe in Metern, exklusiv" aria-describedby="${themeErrorId}" placeholder="0"><span aria-hidden="true">m</span></label>
                </div>
                <div class="vm-theme-classes" role="group" aria-label="Sichtbare Höhenklassen in Metern"></div>
              </div>
              <small class="vm-height-error" id="${themeErrorId}" role="status" hidden></small>
              <button type="button" class="vm-height-reset" aria-label="Filter zurücksetzen" title="Filter zurücksetzen">Zurücksetzen</button>
            </div>
          </div>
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
        if (event.pointerType === 'mouse' && !this.draggingHeight && !this.panel.contains(document.activeElement) && document.activeElement !== this.options) this.setPanel(false);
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
        if (key === 'buildings') {
          if (!this.layers[key]) this.selectedBuilding = null;
          this.themePanel.hidden = !this.layers[key];
        }
        notifyChange();
      });

      this.setupTheme(listen);
      const reposition = () => this.positionPanel();
      this.panelObserver = new ResizeObserver(reposition);
      this.panelObserver.observe(this.panel);
      this.panelObserver.observe(map.getContainer());
      for (const el of map.getContainer().querySelectorAll('.maplibregl-ctrl-bottom-left,.maplibregl-ctrl-bottom-right')) this.panelObserver.observe(el);
      listen(window, 'resize', reposition);
      if (window.visualViewport) {
        listen(window.visualViewport, 'resize', reposition);
        listen(window.visualViewport, 'scroll', reposition);
      }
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

    setupTheme(listen) {
      this.themePanel = this.panel.querySelector('.vm-building-theme');
      this.themeSelect = this.themePanel.querySelector('select');
      this.themeFilter = this.themePanel.querySelector('.vm-theme-filter');
      this.themeClasses = this.themePanel.querySelector('.vm-theme-classes');
      this.heightRange = this.themePanel.querySelector('.vm-height-range');
      const apply = () => this.engine?.setBuildingTheme(this.buildingTheme);
      listen(this.themeSelect,'change',() => {
        this.buildingTheme.id = this.themeSelect.value;
        this.themeFilter.hidden = this.buildingTheme.id === 'standard';
        apply();
      });
      listen(this.themeClasses,'change',event => {
        const n = Number(event.target.dataset.index);
        if (!Number.isInteger(n)) return;
        this.buildingTheme.classes[n] = event.target.checked;
        apply();
      });
      const fields = ['minimum','maximum'];
      const controls = Object.fromEntries(fields.map(key => [key,{
        exact:this.heightRange.querySelector('[data-limit-value="' + key + '"]'),
        slider:this.heightRange.querySelector('[data-limit-slider="' + key + '"]')
      }]));
      const error = this.themePanel.querySelector('.vm-height-error');
      const rail = this.heightRange.querySelector('.vm-height-rail');
      const stem = rail.querySelector('.vm-height-stem');
      let limit = 100, drag;
      const openValue = key => key === 'minimum' ? 0 : limit + 1;
      const valueFor = key => this.buildingTheme[key] ?? openValue(key);
      const allowed = key => {
        const {minimum,maximum} = this.buildingTheme;
        return key === 'minimum'
          ? [0, maximum == null ? limit : Math.max(0,Math.ceil(maximum) - 1)]
          : [minimum == null ? 1 : Math.max(1,Math.floor(minimum) + 1),limit + 1];
      };
      const refresh = (keepExact = null) => {
        for (const key of fields) {
          const {exact,slider} = controls[key], value = this.buildingTheme[key];
          if (keepExact !== key) exact.value = value == null ? '' : String(value);
          const [min,max] = allowed(key);
          slider.min = String(Math.min(min,valueFor(key)));
          slider.max = String(Math.max(max,valueFor(key)));
          slider.value = valueFor(key);
          slider.setAttribute('aria-valuetext',value == null ? 'Keine Grenze' : value + ' m');
          exact.setAttribute('aria-invalid','false');
          rail.style.setProperty('--vm-' + key,100 * (1 - valueFor(key) / (limit + 1)) + '%');
        }
        const near = Math.abs(valueFor('maximum')-valueFor('minimum'))/(limit+1) < 0.21;
        rail.style.setProperty('--vm-thumb-shift',near ? '5px' : '0px');
        error.hidden = true;
      };
      const setFromSlider = (key,value) => {
        const [min,max] = allowed(key);
        const clamped = Math.max(min,Math.min(max,value));
        const next = clamped === openValue(key) ? null : clamped;
        if (next === this.buildingTheme[key]) return;
        this.buildingTheme[key] = next;
        refresh();
        apply();
      };
      const valueAt = y => {
        const box = stem.getBoundingClientRect();
        return Math.round(Math.max(0,Math.min(1,(box.bottom - y) / Math.max(box.height,1))) * (limit + 1));
      };
      const nearest = value => Math.abs(valueFor('maximum')-value) < Math.abs(valueFor('minimum')-value) ? 'maximum' : 'minimum';
      listen(rail,'pointerdown',event => {
        if (drag || event.button !== 0) return;
        const value = valueAt(event.clientY);
        const hit = event.target.closest?.('[data-limit-thumb]')?.dataset.limitThumb;
        const key = hit || nearest(value);
        const bounds = stem.getBoundingClientRect();
        const centre = bounds.bottom - valueFor(key)/(limit+1)*bounds.height;
        drag = {key,id:event.pointerId,offset:hit ? event.clientY - centre : 0};
        this.draggingHeight = true;
        event.preventDefault();
        event.stopPropagation();
        controls[key].slider.focus({preventScroll:true});
        rail.setPointerCapture(event.pointerId);
        if (!hit) setFromSlider(key,value);
      });
      listen(rail,'pointermove',event => {
        if (drag?.id !== event.pointerId) return;
        event.stopPropagation();
        setFromSlider(drag.key,valueAt(event.clientY - drag.offset));
      });
      const finish = event => {
        if (drag?.id !== event.pointerId) return;
        event.stopPropagation();
        drag = undefined;
        this.draggingHeight = false;
      };
      listen(rail,'pointerup',finish);
      listen(rail,'pointercancel',finish);
      listen(rail,'lostpointercapture',finish);
      for (const key of fields) {
        const {exact,slider} = controls[key];
        const other = key === 'minimum' ? 'maximum' : 'minimum';
        listen(slider,'input',() => setFromSlider(key,Number(slider.value)));
        listen(exact,'input',() => {
          const value = exact.value.trim().replace(',','.');
          const n = /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) ? Number(value) : NaN;
          const bound = this.buildingTheme[other];
          const valid = value === '' || (Number.isFinite(n) && n >= 0 && n <= 9999 &&
            (bound == null || (key === 'minimum' ? n < bound : n > bound)));
          exact.setAttribute('aria-invalid',String(!valid));
          error.textContent = 'Die Obergrenze muss über der Untergrenze liegen (0–9999 m).';
          error.hidden = valid;
          if (!valid) return;
          this.buildingTheme[key] = value === '' ? null : n;
          limit = Math.max(100,Math.ceil((Math.max(this.buildingTheme.minimum ?? 0,this.buildingTheme.maximum ?? 0)+1)/25)*25);
          refresh(key);
          apply();
        });
      }
      listen(this.themePanel.querySelector('.vm-height-reset'),'click',() => {
        this.buildingTheme.classes = [];
        this.buildingTheme.minimum = this.buildingTheme.maximum = null;
        limit = 100;
        for (const input of this.themeClasses.querySelectorAll('input')) input.checked = true;
        refresh();
        apply();
      });
      refresh();
    }

    enableTheme(theme) {
      if (!this.themeSelect.querySelector('option[value="' + theme.id + '"]')) {
        this.themeSelect.add(new Option(theme.label,theme.id));
        // Highest floor first in visual and keyboard order; keep the original class IDs.
        const floors = theme.classes.map((item,i) => ({item,i})).reverse();
        floors.push({item:theme.unknown,i:theme.classes.length});
        floors.forEach(({item,i}) => {
          const label = document.createElement('label');
          const unknown = item === theme.unknown;
          label.className = unknown ? 'vm-theme-unknown' : 'vm-highrise-floor';
          label.title = item.label;
          const input = document.createElement('input');
          input.type = 'checkbox'; input.dataset.index = String(i);
          input.checked = this.buildingTheme.classes[i] !== false;
          input.setAttribute('aria-label',item.label);
          const swatch = document.createElement('span');
          swatch.className = 'vm-theme-swatch';
          swatch.style.setProperty('--vm-class-color', item.color);
          swatch.setAttribute('aria-hidden','true');
          if (unknown) {
            label.append(input,swatch,document.createTextNode(item.label));
          } else {
            const caption = document.createElement('span');
            caption.className = 'vm-floor-caption';
            caption.textContent = item.label;
            caption.setAttribute('aria-hidden','true');
            label.append(input,swatch,caption);
          }
          this.themeClasses.append(label);
        });
      }
      this.themePanel.hidden = !this.layers.buildings;
    }

    restore(state, automatic) {
      this.selectedBuilding = state.buildings === false ? null : state.building ?? null;
      for (const input of this.panel.querySelectorAll('[data-tileset]')) {
        const key = input.dataset.tileset;
        this.layers[key] = input.checked = state[key] !== false;
        this.engine?.setEnabled(key,this.layers[key]);
      }
      this.themePanel.hidden = !this.layers.buildings || this.themeSelect.options.length < 2;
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
      if (open) this.positionPanel();
    }

    positionPanel() {
      if (this.panel.hidden || !this.container.isConnected) return;
      const map = this.map.getContainer(), bounds = map.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = Math.max(bounds.top,viewport?.offsetTop ?? 0) + 8;
      let bottom = Math.min(bounds.bottom,(viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight)) - 8;
      const panelBounds = this.panel.getBoundingClientRect();
      // Desktop panels don't need to avoid the basemap picker on the opposite side.
      const footers = map.querySelectorAll('.maplibregl-ctrl-bottom-left > *, .maplibregl-ctrl-bottom-right > *, .vtb-basemap-control');
      for (const el of footers) {
        const rect = el.getBoundingClientRect();
        if (rect.height && rect.top > top && rect.right > panelBounds.left && rect.left < panelBounds.right)
          bottom = Math.min(bottom,rect.top - 8);
      }
      this.panel.style.setProperty('--vm-3d-panel-limit', Math.max(0,bottom - top) + 'px');
      const anchor = this.container.getBoundingClientRect();
      const height = this.panel.getBoundingClientRect().height;
      this.panel.style.setProperty('--vm-3d-panel-top',panelOffset(anchor.top,anchor.height,height,top,bottom) + 'px');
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
        const [{ installBasemap3D, arrangePrisma3DLabels, sources3D },{ heightTheme }] = await Promise.all([
          import(new URL('./basemap-3d.mjs?v=height-vertical', moduleUrl).href),
          import(new URL('./building-themes.mjs?v=height-vertical', moduleUrl).href)
        ]);
        if (current !== this.revision || !this.enabled) return;
        this.enableTheme(heightTheme);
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
          buildingTheme: this.buildingTheme,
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
      this.panelObserver?.disconnect();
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
