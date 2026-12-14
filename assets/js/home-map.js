(() => {
  const modules = window.vectormapModules;
  const base = modules?.baseMap;
  const status = document.getElementById("home-map-status");
  const buttons = [...document.querySelectorAll("[data-home-style]")];
  const activate = document.getElementById("home-map-activate");
  const mapLink = document.getElementById("home-map-link");
  const headerLink = document.getElementById("header-map-link");
  const previewStatus = document.getElementById("style-map-status");
  const previewButtons = [...document.querySelectorAll("[data-preview-style]")];
  const places = [
    { name: "Winterthur", center: [8.7241, 47.4987] },
    { name: "Zürich", center: [8.5417, 47.3728] },
    { name: "Bern", center: [7.4474, 46.948] },
    { name: "Thun", center: [7.628, 46.758] },
    { name: "Basel", center: [7.5896, 47.5584] },
    { name: "Lugano", center: [8.9511, 46.0037] },
    { name: "Hafen Romanshorn", center: [9.3812, 47.5657] },
    { name: "Appenzell", center: [9.4089, 47.3308] },
    { name: "Rheinfall", center: [8.6153, 47.6779] },
    { name: "Luzern – Kapellbrücke", center: [8.3078, 47.0513] },
    { name: "Schloss Chillon", center: [6.9275, 46.4142] },
    { name: "Genf – Jet d'eau", center: [6.1558, 46.2074] },
    { name: "St. Gallen – Stiftsbezirk", center: [9.3768, 47.4239] },
    { name: "Zermatt", center: [7.7491, 46.0207] },
    { name: "Grindelwald", center: [8.0343, 46.6242] },
    { name: "Interlaken", center: [7.8632, 46.6863] },
    { name: "Bellinzona – Castelgrande", center: [9.0224, 46.1931] },
    { name: "Chur", center: [9.5321, 46.8508] },
    { name: "Gruyères", center: [7.082, 46.5833] },
    { name: "Lausanne – Ouchy", center: [6.6288, 46.5077] }
  ];
  const place = places[Math.floor(Math.random() * places.length)];
  const styles = {
    light: "styles/ch.vectormap.lightbasemap.json",
    gta: "styles/ch.vectormap.gta.json",
    prisma: "styles/ch.vectormap.prisma.json"
  };
  const homeStyles = Object.keys(styles);
  let currentStyle = homeStyles[Math.floor(Math.random() * homeStyles.length)];
  const prismaCamera = { pitch: 48, bearing: -24 };
  const flatCamera = { pitch: 0, bearing: 0 };
  let map;
  let previewMap;
  let previewStyle = "light";
  const setPreviewStatus = (message) => { previewStatus.textContent = message; previewStatus.hidden = !message; };
  const initPreview = async () => {
    try {
      previewMap = await base.createMap({ container: "style-map", styleUrl: styles.light, center: place.center, zoom: 14,
        controls: { navigation: false, fullscreen: false, geolocate: false, search: false } });
      if (!previewMap) throw new Error("Preview unavailable");
      previewMap.scrollZoom.disable();
      previewMap.dragPan.disable();
      previewMap.touchZoomRotate.disable();
      previewMap.doubleClickZoom.disable();
      previewButtons.forEach((button) => { button.disabled = false; });
      setPreviewStatus("");
    } catch (error) {
      console.error("Kartenvorschau nicht verfügbar", error);
      setPreviewStatus("Kartenvorschau nicht verfügbar. Die Kartenstile findest du über den Link nebenan.");
    }
  };
  previewButtons.forEach((button) => button.addEventListener("click", async () => {
    const name = button.dataset.previewStyle;
    if (!previewMap || !styles[name] || name === previewStyle) return;
    previewButtons.forEach((item) => { item.disabled = true; });
    setPreviewStatus("Kartenstil wird geladen …");
    try {
      const style = await base.loadStyle(styles[name]);
      if (!style) throw new Error("Style unavailable");
      previewMap.setStyle(style, { diff: false });
      previewStyle = name;
      previewButtons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
      setPreviewStatus("");
    } catch (error) {
      console.error(error);
      setPreviewStatus("Kartenstil konnte nicht geladen werden. Bitte erneut versuchen.");
    } finally { previewButtons.forEach((item) => { item.disabled = false; }); }
  }));
  const setStatus = (message) => {
    status.textContent = message;
    status.hidden = !message;
  };
  const setBusy = (busy) => buttons.forEach((button) => { button.disabled = busy; });
  const updateSelection = () => {
    buttons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.homeStyle === currentStyle)));
    const suffix = currentStyle === "light" ? "" : "?style=" + currentStyle;
    mapLink.href = "maps/map/" + suffix;
    headerLink.href = "maps/map/" + suffix;
  };
  const switchStyle = async (name) => {
    if (!map || !homeStyles.includes(name) || name === currentStyle) return;
    setBusy(true);
    setStatus("Kartenstil wird geladen …");
    try {
      const next = await base.loadStyle(styles[name]);
      if (!next) throw new Error("Style unavailable");
      const wasPrisma = currentStyle === "prisma";
      if (wasPrisma) modules.threeDState?.deactivateDefault(map, false);
      map.setStyle(next, { diff: false });
      currentStyle = name;
      if (name === "prisma") {
        map.jumpTo(prismaCamera);
        modules.threeDState?.restore(map, {}, true);
      } else if (wasPrisma) {
        map.jumpTo(flatCamera);
      }
      updateSelection();
      setStatus("");
    } catch (error) {
      console.error(error);
      setStatus("Kartenstil konnte nicht geladen werden. Bitte erneut versuchen.");
    } finally { setBusy(false); }
  };
  buttons.forEach((button) => button.addEventListener("click", () => switchStyle(button.dataset.homeStyle)));
  const setInteraction = (enabled) => {
    if (!map) return;
    // Deliberate activation prevents the map from trapping page scrolling.
    if (enabled) {
      map.scrollZoom.enable();
      map.touchZoomRotate.enable();
      map.dragPan.enable();
    } else {
      map.scrollZoom.disable();
      map.touchZoomRotate.disable();
      if (window.matchMedia("(pointer: coarse)").matches) map.dragPan.disable();
      else map.dragPan.enable();
    }
    activate.setAttribute("aria-pressed", String(enabled));
    activate.textContent = enabled ? "Scrollen freigeben" : "Karte bedienen";
  };
  activate.addEventListener("click", () => setInteraction(activate.getAttribute("aria-pressed") !== "true"));
  const init = async () => {
    try {
      if (!base) throw new Error("Base map module unavailable");
      const createHomeMap = (style) => base.createMap({
        container: "home-map",
        styleUrl: styles[style],
        center: place.center,
        // Keep the initial extent usable even without cadastral detail at zoom 15.
        zoom: 14.8,
        ...(style === "prisma" ? prismaCamera : flatCamera),
        controls: { navigation: true, fullscreen: false, geolocate: false, search: true }
      });
      map = await createHomeMap(currentStyle);
      if (!map && currentStyle !== "light") {
        currentStyle = "light";
        map = await createHomeMap(currentStyle);
      }
      if (!map) throw new Error("Map unavailable");
      if (currentStyle === "prisma") modules.threeDState?.restore(map, {}, true);
      updateSelection();
      initPreview();
      setInteraction(false);
      window.vectormapSearchConfig = {
        map,
        mapContainer: "home-map",
        controls: { navigation: true, fullscreen: false, geolocate: false, search: true },
        placeholder: "Ort oder Adresse",
        buttonLabel: "Suchen",
        labelText: "Suche",
        clearButtonLabel: "Suchmarker entfernen",
        idleMessage: "Suchbegriff eingeben.",
        loadingMessage: "Suche läuft …",
        emptyMessage: "Keine Ergebnisse.",
        errorMessage: "Suche fehlgeschlagen.",
        flyDuration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900,
        fitDuration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900
      };
      // Search registers against the existing map; never creates a second map.
      base.loadScript(new URL("assets/js/modules/search-map.js", document.baseURI).href)
        .catch((error) => console.error("Search unavailable", error));
      const ready = () => {
        setStatus("");
        setBusy(false);
        activate.disabled = false;
      };
      if (map.loaded()) ready();
      else {
        const timeout = window.setTimeout(() => {
          setStatus("Die Karte benötigt länger. Du kannst die Hauptkarte direkt öffnen.");
          setBusy(false);
          activate.disabled = false;
        }, 15000);
        map.once("load", () => { window.clearTimeout(timeout); ready(); });
      }
    } catch (error) {
      console.error(error);
      setStatus("Die Karte konnte nicht geladen werden. Öffne die Hauptkarte oder versuche es später erneut.");
      setPreviewStatus("Kartenvorschau nicht verfügbar. Die Kartenstile findest du über den Link nebenan.");
    }
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(init, { timeout: 1000 });
  else window.setTimeout(init, 0);
})();
