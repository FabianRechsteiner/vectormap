(() => {
  const button = document.getElementById("copy-attribution");
  const source = document.getElementById("attribution-text");
  const status = document.getElementById("copy-status");
  if (!button || !source || !status) return;
  button.addEventListener("click", async () => {
    const plainText = Array.from(source.childNodes, (node) =>
      node.nodeType === Node.ELEMENT_NODE && node.tagName === "A"
        ? `${node.textContent} (${node.href})`
        : node.textContent
    ).join("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      if (navigator.clipboard.write && typeof ClipboardItem !== "undefined") {
        try {
          await navigator.clipboard.write([new ClipboardItem({
            "text/html": new Blob([source.innerHTML], { type: "text/html" }),
            "text/plain": new Blob([plainText], { type: "text/plain" })
          })]);
        } catch (_) {
          await navigator.clipboard.writeText(plainText);
        }
      } else {
        await navigator.clipboard.writeText(plainText);
      }
      status.textContent = "Quellenangabe kopiert.";
    } catch (_) {
      status.textContent = "Kopieren nicht möglich. Markiere den Text und kopiere ihn manuell.";
    }
  });
})();
