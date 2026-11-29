(() => {
  const button = document.getElementById("copy-attribution");
  const source = document.getElementById("attribution-text");
  const status = document.getElementById("copy-status");
  if (!button || !source || !status) return;
  button.addEventListener("click", async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(source.textContent);
      status.textContent = "Quellenangabe kopiert.";
    } catch (_) {
      status.textContent = "Kopieren nicht möglich. Markiere den Text und kopiere ihn manuell.";
    }
  });
})();
