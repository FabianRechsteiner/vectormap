# Prisma

Prisma ist eine Hintergrundkarte für die Hauptkarte, in 2D und 3D. Der technische Stilname in bestehenden Kartenlinks bleibt `stadtlandschaft`. Für die 3D-Ansicht kann `3d=1` ergänzt werden. Die Vergleichsansicht verwendet weiterhin ihre bestehenden Stile.

Unter Zoom 15 stammen die vereinfachten Grundflächen von swisstopo. Ab Zoom 15 übernimmt die Vectormap-Bodenbedeckung, ohne doppelte Wasser- oder gewöhnliche Landflächen. AV-Daten sind nicht flächendeckend verfügbar; ausserhalb ihrer Abdeckung gibt es bei hoher Vergrösserung keinen Rückfall auf gröbere Geometrien. Materialmuster sind illustrativ, keine einzeln kartierten Beläge oder Beete.

Landrelief und Gelände verwenden dieselbe Mapterhorn-Quelle. Nur bei Romanshorn zeigt Prisma gemessene, geglättete Tiefenfarben aus swissBATHY3D (3 m, LV95/LN02) über dem Wasser. Bekannte AV-Landflächen begrenzen die Färbung; Datenlücken erhalten keine geschätzten Werte. Die Tiefenfarben beruhen auf einer festen Referenzhöhe (siehe [Datenlizenz und Quellen](../../DATA_LICENSE.md#zusätzliche-quellen-für-prisma)), nicht einem Live-Pegel. Eine separate Seebodenschummerung gibt es nicht.

Gebäudemodelle, Vegetation und Gebäudeabfrage stammen aus dem bestehenden 3D-Modul. In geneigter Ansicht können punktförmige Beschriftungen eine kurze Linie zu ihrer Position zeigen. Strassennamen können von 3D-Modellen verdeckt werden; andere Linienbeschriftungen bleiben auf ihrer Geometrie. Wasser- und Grasanimationen sind nicht Bestandteil dieser Version.

## Dateien erzeugen

Für die statischen Kartenstile ist kein Build nötig. Die folgenden Befehle dienen nur dazu, die mitgelieferten Dateien zu erneuern. Benötigt werden Python mit GDAL/OGR (MVT-Unterstützung), NumPy, SciPy und Pillow sowie das [ESRI-ASCII-Archiv Bodensee](https://data.geo.admin.ch/ch.swisstopo.swissbathy3d/swissbathy3d_bodensee/swissbathy3d_bodensee_2056_5728.esriasciigrid.zip). Der Rohdatensatz wird nicht im Repository abgelegt. Der Tiefengenerator lädt ausserdem Wasserpolygone von swisstopo.

```sh
work=$(mktemp -d)
python3 scripts/stadtlandschaft/make-bathy.py /pfad/zum/bodensee-archiv.zip "$work"
python3 scripts/stadtlandschaft/clip-bathy.py "$work" \
  scripts/stadtlandschaft/data/av-land-blocker-1536x1600.png assets/stadtlandschaft
python3 scripts/stadtlandschaft/make-style.py .
```

Die mitgelieferte Maske rasterisiert alle Nicht-Wasserflächen von AV Bodenbedeckung bei Zoom 15 im gleichen Web-Mercator-Ausschnitt. Archivstand, Ausschnitt, Kachelprüfsummen und Maskenprüfsumme stehen in [`data/provenance.json`](data/provenance.json). Die Maske entfernt bekannte Landflächen und erweitert nie die gemessene Abdeckung.

## Prüfen

```sh
node scripts/stadtlandschaft/check-style.cjs
node scripts/stadtlandschaft/check-labels.mjs
node scripts/stadtlandschaft/check-relief-control.cjs
```

Die Tests prüfen Stil, URL-Zustand und 3D-Integration ohne GPU. Für eine visuelle Kontrolle eignen sich die Winterthurer Altstadt, der Eulachpark und das Ufer bei Romanshorn. Auf einem Mobilgerät sind zusätzlich Bildrate, Lesbarkeit und Gebäudeauswahl zu prüfen.
