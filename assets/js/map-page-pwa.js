(function initMapPagePwa() {
  // The dedicated map host serves this page directly at /. Give it its own
  // manifest before the demo-page pathname check, and don't use the site worker.
  if (window.location.hostname === "map.vectormap.ch") {
    for (const [rel, href] of [
      ["manifest", "/assets/pwa/map.webmanifest"],
      ["apple-touch-icon", "/assets/pwa/map-icon-180.png?v=2"]
    ]) {
      const link = document.createElement("link");
      link.rel = rel;
      link.href = href;
      document.head.appendChild(link);
    }
    return;
  }

  const path = window.location.pathname;
  if (!path.includes("/maps/")) {
    return;
  }

  const pageTitle = document.title || "Vectormap Karte";
  const metadata = window.vectormapMapPwa || {};
  const appName = metadata.name || pageTitle;
  const shortName = metadata.shortName || appName.slice(0, 12);
  const rootPrefix = path.includes("/maps/") ? "../.." : ".";
  const iconPath = `${rootPrefix}/assets/images/logo_v.png`;
  const scopePath = new URL("../", window.location.href).pathname;

  const manifest = {
    id: path,
    name: appName,
    short_name: shortName,
    start_url: path,
    scope: scopePath,
    display: "standalone",
    background_color: "#0b111c",
    theme_color: "#0b111c",
    description: metadata.description || "Installierbare Vectormap-Karte.",
    icons: [
      {
        src: iconPath,
        sizes: "192x192",
        type: "image/png",
        purpose: "any"
      },
      {
        src: iconPath,
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable"
      }
    ]
  };

  const manifestLink = document.createElement("link");
  manifestLink.rel = "manifest";
  manifestLink.href = `data:application/manifest+json,${encodeURIComponent(
    JSON.stringify(manifest)
  )}`;
  document.head.appendChild(manifestLink);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (!themeMeta) {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = "#0b111c";
    document.head.appendChild(meta);
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function onLoad() {
      navigator.serviceWorker.register(`${rootPrefix}/service-worker.js`).catch(
        function () {
          // Keep pages functional when service worker registration fails.
        }
      );
    });
  }
})();
