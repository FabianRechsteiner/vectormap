# Adresssuche prüfen

`mobile-fixture.html.txt` vorübergehend als `_search-fixture.html` in den Dokumentstamm kopieren und im lokalen Browser öffnen; nach dem Test wieder entfernen. Es verwendet das echte Suchmodul und die Karten-CSS, aber simuliert MapLibre, Tastaturhöhe und Suchdienst. Keine Testseite ausliefern.

1. Links (390 px) Adresssuche öffnen: Fokus liegt sofort im sichtbaren Feld oben. Nach Eingabe die beiden Tastatur-Simulationen auslösen; Feld und erste Treffer müssen oberhalb der Tastatur sichtbar und anklickbar bleiben.
2. Kurze Eingabe, `Leer`, `Fehler` und `Fallback` testen. Einen Treffer per Klick und per Enter wählen: Suchfenster schliesst, Karte und Markierung aktualisieren sich. Markierung entfernen und dieselbe Adresse erneut eingeben.
3. Nach Eingabe von `Späte Antwort` während der Anfrage mit × schliessen. Wenn die Antwort eintrifft, muss die Suche geschlossen bleiben.
4. Rechts (750 px) nach einem Ort suchen: Feld bleibt neben dem Icon; Auswahl und Schliessen funktionieren weiterhin. Mit `?mode=desktop&q=Bahnhof%20Winterthur` lässt sich ein übergebener Suchbegriff prüfen.
5. Für Gerätefreigabe separat auf Android und iOS mit echter Tastatur testen: Hoch- und Querformat, Vollbild und Wechsel zwischen Kartenmodi. Die Browser-Fixture belegt weder native Tastaturbedienung noch ein gerätespezifisches WebGL-Verhalten.

GitHub: #13.
