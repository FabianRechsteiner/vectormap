# Mobile Geodaten-Suche prüfen

Für den lokalen Test `mobile-fixture.html.txt` als `index.html` und
`assets/js/modules/ogc-control.js` als `ogc-control.js` in dasselbe temporäre
Verzeichnis kopieren und per lokalem Webserver öffnen. Die Testseite simuliert
die Karte und ein WMS-GetCapabilities; sie wird nicht als ausführbare Testseite
ausgeliefert.

- In der 320-px-Ansicht «OGC-Layer hinzufügen» öffnen und
  `https://fixture.test/wms?SERVICE=WMS&REQUEST=GetCapabilities` eingeben.
  Alle Tabs bleiben im Bild; auch ein langer Layername erzeugt keinen
  horizontalen Überlauf. Das Plus hat mindestens 44 × 44 px.
- «Baumkataster» hinzufügen und Bestätigung sowie Zähler prüfen. Der Filter
  «Baumstandort» liefert genau einen Treffer.
- In der 620-px-Ansicht «Tastatur simulieren» wählen. Die Höhe des Panels folgt
  dem sichtbaren Ausschnitt. Der Filter und die vertikal scrollbare Liste
  bleiben nutzbar; Escape schliesst und setzt den Fokus auf den Auslöser.
- Bei 1000 px bleiben Desktop-Sidebar und der beschriftete Hinzufügen-Button
  erhalten. Auf echten Android- und iOS-Geräten separat prüfen; die Testseite
  simuliert nur Tastaturabmessungen und lädt keine externen Dienste.

## Hintergrundkarte wechseln

`node scripts/ogc/check-overlay-style.cjs` prüft die Zusammensetzung
des neuen Stils für WMS/WMTS, Zielkarten, Sichtbarkeit und Deckkraft.
Im Browser-Fixture zwei Layer hinzufügen, dann «Grundkarte wechseln»,
«Stil ohne Hook ersetzen» und «Späte Grundkartenebene» testen. Beide WMS
müssen in derselben Reihenfolge über den Hintergrundebenen bleiben.

### 3D und WMS zusammen

Im Browser-Fixture zwei WMS-Layer hinzufügen und nacheinander «Prisma-Labels»,
«3D-Gebäude laden» und «3D-Bäume laden» wählen. Reihenfolge von unten:
Grundkarte, beide WMS in ihrer bisherigen Reihenfolge, Gebäude und Bäume,
Prisma-Vordergrundbeschriftung. Nach «Grundkarte wechseln» bleiben die WMS
auch in 2D erhalten. Dann ohne Prisma-Labels erneut ein 3D-Modell hinzufügen:
Es muss über beiden WMS liegen. Die Testseite prüft die Ebenenreihenfolge,
nicht die GPU-Darstellung tatsächlicher 3D-Tiles.
