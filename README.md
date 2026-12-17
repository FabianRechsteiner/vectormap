# Vectormap

- Code-Lizenz: BSD-3-Clause License (siehe LICENSE)
- Daten-Lizenz: siehe DATA_LICENSE.md
- Quellenangabe erforderlich (kantonal unterschiedlich), siehe Tabelle in DATA_LICENSE.md

## 3D-Modus der Hauptkarte

In der Einzelkarte unter `maps/map/` schaltet der Würfel rechts in die 3D-Ansicht. Im Untermenü lassen sich Gebäude und Bäume separat ein- und ausschalten. Es öffnet sich mit der Maus beim Darüberfahren, auf Touchgeräten mit der Optionstaste unter dem Würfel. Die Einzelkarte lädt Höhen- und 3D-Daten erst, wenn der Modus eingeschaltet ist. Der Kartenvergleich bleibt unabhängig davon. Gebäude und Bäume werden über der Grundkarte gezeichnet: Wo ihre Silhouetten Text überdecken, sind Hausnummern und Strassennamen nicht sichtbar. Beschriftungen ausserhalb der Silhouetten bleiben sichtbar.

`assets/js/modules/three-d-control.js` registriert das Bedienelement; `basemap-3d.mjs` verwaltet die 3D Tiles. Die 2D-Grundkarte und ihre Bedienelemente bleiben erhalten. Gelände und Relief stammen von Mapterhorn, die 3D-Modelle von swisstopo. Für die mitgelieferten swisstopo-Tilesets ist die bei Winterthur und Lauterbrunnen getestete Höheneinstellung hinterlegt; weitere Tilesets behalten standardmässig ihre normale ECEF-Höhenumrechnung.

## PWA

Die Website unterstuetzt eine schlanke Progressive-Web-App-Basis:

- Installierbar ueber `manifest.webmanifest`
- Service Worker mit Offline-Fallback auf `offline.html`
- Lokale Kernseiten und lokale Assets werden gecacht
- Externe Kartenressourcen (Tiles, Glyphs, Sprites, CDN-Dateien) werden bewusst nicht aggressiv offline gecacht

### Hauptkarte als App installieren

Die Hauptkarte unter [map.vectormap.ch](https://map.vectormap.ch/) hat ein eigenes Installationsmanifest und erscheint als **Vectormap** mit dem petrolfarbenen V auf weissem Grund. Sie startet direkt auf dieser Domain, ohne die Website-App von `vectormap.ch` zu ersetzen. Die Karte benötigt weiterhin eine Internetverbindung.

- **Android:** Karte in Chrome öffnen, dann im Browsermenü **App installieren** bzw. **Zum Startbildschirm hinzufügen** wählen.
- **iOS:** Karte in Safari öffnen, **Teilen → Zum Home-Bildschirm** wählen und, sofern angezeigt, **Als Web-App öffnen** eingeschaltet lassen.
- **Desktop:** Karte in Chrome oder Edge öffnen und die Installationsfunktion des Browsers verwenden.

Die Karten-Domain verlinkt `/assets/pwa/map.webmanifest` und registriert keinen Service Worker. Die Website-PWA und die Kartenbeispiele auf der Website behalten ihr bisheriges Verhalten. Prüfen: `node --test tests/map-pwa.test.cjs`.

### Kartenbeispiele als eigene App installieren

Jede Karte unter `maps/<name>/` kann als eigene Web-App installiert werden und startet wieder auf ihrer jeweiligen Karten-URL.

- Android (Chrome): Menü (drei Punkte) -> `App installieren` oder `Zum Startbildschirm hinzufuegen`
- iOS (Safari): Teilen -> `Zum Home-Bildschirm`
- Nach Manifest- oder Icon-Aenderungen ggf. alte App-Verknuepfung entfernen und neu installieren

### Regel fuer neue Karten

Damit neue Karten automatisch installierbar sind, muss in jeder neuen Karten-Seite unter `maps/<name>/index.html` nur dieses Script eingebunden werden:

- `../../assets/js/map-page-pwa.js`

Optional kann pro Seite `window.vectormapMapPwa` gesetzt werden, um App-Name und Kurzname zu steuern.

### Entwicklung und Test

- Nach Aenderungen am Service Worker Browser-Tab neu laden und ggf. den Service-Worker-Cache in den DevTools loeschen.
- Fuer einen Offline-Test in DevTools den Netzwerkmodus auf `Offline` setzen und eine Seite neu laden.

# Bildnachweis

Das GTA-Vorschaubild zeigt Miami Beach. Foto: [Brice Cooper auf Unsplash](https://unsplash.com/photos/qRQGCraDmXU), verwendet unter der [Unsplash-Lizenz](https://unsplash.com/license).
