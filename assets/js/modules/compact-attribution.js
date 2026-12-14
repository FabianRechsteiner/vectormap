(() => {
  // Keep MapLibre's source visibility, disclosure button, and event lifecycle.
  // Only normalize known credits in the single-map view.
  const providers = [
    [/^(?:3D:\s*)?(?:©\s*)?swisstopo$/i, "© swisstopo",
      "https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste",
      /(?:^|\.)(?:swisstopo\.admin\.ch|geo\.admin\.ch)$/i],
    [/^(?:©\s*)?vectormap$/i, "© Vectormap", "https://vectormap.ch/", /(?:^|\.)vectormap\.ch$/i],
    [/^(?:©\s*)?geodienste\.ch$/i, "geodienste.ch", "https://geodienste.ch/terms-of-use", /(?:^|\.)geodienste\.ch$/i],
    [/^(?:©\s*)?mapterhorn$/i, "© Mapterhorn", "https://mapterhorn.com/attribution/", /(?:^|\.)mapterhorn\.com$/i],
    [/^(?:©\s*)?BFS\s*\/\s*GEOSTAT$/i, "© BFS / GEOSTAT", "https://www.bfs.admin.ch/", /(?:^|\.)bfs\.admin\.ch$/i]
  ];

  const match = (label, anchor) => {
    const provider = providers.find(([pattern]) => pattern.test(label));
    if (!provider || !anchor) return provider;
    try {
      const url = new URL(anchor.href);
      return ["https:", "http:"].includes(url.protocol) && provider[3].test(url.hostname)
        ? provider : null;
    } catch {
      return null;
    }
  };

  const condense = (inner) => {
    if (inner.children.length === 1 && inner.firstChild === inner.firstElementChild &&
        inner.firstElementChild.hasAttribute("data-vm-compact-credits")) return;
    const entries = [];
    let foundKnown = false;
    const add = (label, node) => {
      const value = label.trim();
      if (!value && !node) return;
      const provider = value && match(value, node?.tagName === "A" ? node : null);
      if (provider) foundKnown = true;
      entries.push({provider, node, label: value});
    };

    for (const node of inner.childNodes) {
      if (node.nodeType === 3) {
        for (const group of node.textContent.split(/[|·]/)) {
          const parts = group.split(",").map(s => s.trim()).filter(Boolean);
          if (parts.length && parts.every(part => match(part))) {
            parts.forEach(part => add(part));
          } else {
            add(group.trim().replace(/^[,\s]+|[,\s]+$/g, ""));
          }
        }
      } else if (node.nodeType === 1) {
        // Leave unknown markup and hyperlinks untouched.
        add(node.tagName === "A" ? node.textContent : "", node);
      }
    }
    if (!foundKnown) return;

    const doc = inner.ownerDocument;
    const row = doc.createElement("span");
    row.setAttribute("data-vm-compact-credits", "");
    const seen = new Set();
    for (const {provider, node, label} of entries) {
      if (provider && seen.has(provider)) continue;
      if (row.childNodes.length) row.append(" · ");
      if (provider) {
        seen.add(provider);
        const link = doc.createElement("a");
        link.href = provider[2];
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = provider[1];
        row.append(link);
      } else {
        row.append(node || label);
      }
    }
    inner.replaceChildren(row);
  };

  window.vectormapCompactAttribution = (maplibre) => {
    const original = new maplibre.AttributionControl({compact: true});
    let observer;
    return {
      onAdd(map) {
        const details = original.onAdd(map);
        const inner = details.querySelector(".maplibregl-ctrl-attrib-inner");
        if (inner) {
          condense(inner);
          observer = new MutationObserver(() => condense(inner));
          observer.observe(inner, {childList: true});
        }
        return details;
      },
      onRemove(map) {
        observer?.disconnect();
        original.onRemove(map);
      }
    };
  };
})();
