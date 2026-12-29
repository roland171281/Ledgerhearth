# Snippet-Herkunftsprüfung: Ledgerhearth

**Status: unvollständig; eine Ähnlichkeit ist ungeklärt.** Der geplante
automatische Abgleich gegen eine Snippet-Datenbank konnte nicht abgeschlossen
werden. Eine ergänzende, sehr kleine GitHub-Codesuche ergab eine auffällige
Ähnlichkeit in der Markdown-Tabellenverarbeitung. Der Befund beweist weder eine
Übernahme noch die Herkunft des Codes.

## Prüfgegenstand und Zeitpunkt

- Stand: Git-Commit `55a809b730daa00b46995a27d1a588fcfbd307ac`.
- Prüfung: 25. Dezember 2026, vormittags, Zeitzone Europe/Vienna.
- 405 versionierte Dateien: JavaScript, CSS, HTML, SQL, Shell, JSON und YAML
  sowie das Containerfile. Die genaue Auswahl steht in [manifest.txt](manifest.txt).
- Ausgeschlossen: `public/vendor/`, `package-lock.json`, Dokumentation,
  Bilder, ignorierte Nutzerdaten, lokale `node_modules` und Build-Ausgaben.
  Die Prüfung bekannter Fremdkomponenten steht im
  [gesonderten Lizenzbericht](../../third-party-license-audit.md).
- GitHub wurde nur mit sechs ausgewählten Kombinationen von Funktionsnamen
  durchsucht. Das ist keine Suche nach sämtlichen Codefragmenten und kein
  Ersatz für einen datenbankgestützten Snippet-Abgleich.

## Versuch eines Snippet-Abgleichs

Mit SCANOSS-PY 1.54.3 wurden für alle 405 Dateien lokal WFP-Fingerabdrücke
erzeugt (`--all-extensions --all-folders --all-hidden --skip-settings-file`).
Die SHA-256-Prüfsumme der erzeugten WFP-Datei lautet
`4e1f3c5785ad3409a1a95050cee3b48248bdf86257b64088fbf40f41d087f1ea`.
Die Datei liegt komprimiert als [source.wfp.gz](source.wfp.gz) bei; sie enthält
Fingerabdrücke und Dateipfade des untersuchten Projektstands.
Der anschließende Abgleich mit `https://api.osskb.org/scan/direct` verwendete
vier Threads und `--flags 256` und übermittelte Fingerabdrücke und Dateipfade.
Die API antwortete mit HTTP 504 und dem Hinweis, dass der öffentliche Dienst
ausgesetzt ist. Das Programm endete mit Fehlercode 1 und erzeugte **keine
Ergebnisdatei**. Die Zahl unbekannter Treffer ist daher nicht null, sondern
unbekannt. Ein Datenbankstand konnte nicht ermittelt werden.

Die [Mitteilung des Dienstbetreibers](https://www.softwaretransparency.org/osskb)
bestätigt die Aussetzung. Für die dokumentierte lokale Datenbankvariante werden
laut [Projektanleitung](https://github.com/Software-Transparency-Foundation/stf-plagicheck)
ungefähr 1,2 TB Speicher benötigt; sie stand hier nicht zur Verfügung.

## Ergänzende GitHub-Suche

Die sechs Abfragen und zurückgegebenen URLs stehen in
[github-samples.json](github-samples.json). Die GitHub-Code-Suche liefert
Suchtreffer nach Bezeichnern, keine Feststellung über eine Codeübernahme.
Fünf Abfragen ergaben ausschließlich Dateien aus dem eigenen Repository. Die
Abfrage nach `splitTableRow` und `parseTableDelimiter` ergab 19 Dateien, davon
zwei im eigenen Repository und 17 in anderen Repositories. Diese 17 Dateien
wurden für einen ersten Vergleich abgerufen; ein automatischer Vergleich
zusammenhängender Zeilen nach Entfernung von Leerzeichen ist in
[github-comparisons.json](github-comparisons.json) dokumentiert. Diese einfache
Methode erkennt umgeschriebenen Code nur eingeschränkt.

### Offener Befund: Markdown-Tabellenparser

- Eigene Datei: `server/services/documents/markdown/parse-table.js`, Funktionen
  `splitTableRow` und `parseTableDelimiter`, Zeilen 17–59.
- Vergleichsdatei: [metrist38/fefw-recomp, site/app.js](https://github.com/metrist38/fefw-recomp/blob/d1c7ce43277f1821ff129168fa95eb97cedb7ad1/site/app.js#L126-L175).
- Beide Implementierungen verwenden dieselben Funktionsnamen und eine ähnliche
  Abfolge für das Entfernen äußerer Trennzeichen, das Zählen vorangestellter
  Backslashes, das Aufteilen maskierter Tabellenzellen und die Auswertung der
  Ausrichtung. Es gibt auch Unterschiede bei Variablennamen, Kontrollfluss und
  Details der Auswertung. Der automatisierte Zeilenvergleich fand als längsten
  zusammenhängenden Block sechs Zeilen einschließlich Klammern und Leerzeile.
- In der fremden Git-Historie sind beide Funktionen spätestens im Commit
  [`e6d2abd`](https://github.com/metrist38/fefw-recomp/commit/e6d2abd0994fad8f24fc31c83fd3acd1a0d2fa93)
  vom 23. November 2026 vorhanden. Im hiesigen Repository wurden sie im Commit
  `36e5c8c8ceb628b57a77da04a2ad2a1fafe69976` vom 19. Dezember 2026 in
  `server/services/documents/markdown.js` eingeführt und später verschoben.
  Commit-Daten und Ähnlichkeit belegen für sich keine Kopierrichtung.
- GitHub bezeichnet die Lizenz des Vergleichsrepositories als GPL-3.0. Das
  ist ein Hinweis auf die Repository-Lizenz, keine abgeschlossene rechtliche
  Prüfung der konkreten Datei oder einer möglichen Lizenzpflicht.
- **Bewertung: offen.** Herkunft und mögliche gemeinsame Vorlagen prüfen,
  insbesondere vorhandene Entwicklungs- und KI-Sitzungsprotokolle zum
  Tabellen-Commit. Bei verbleibenden Zweifeln IT-/Urheberrechtsberatung
  einbeziehen und eine unabhängige Neuimplementierung der betroffenen
  Funktionen anhand der Anforderungen prüfen. Nicht allein aufgrund dieses
  Berichts eine Rechtsverletzung oder Unbedenklichkeit behaupten.

## Nächste Schritte und Grenzen

1. Mit einem verfügbaren Snippet-Scanner und bekannter Datenbank den gesamten
   ausgewählten Stand erneut abgleichen; Rohbericht und Datenbankstand sichern.
2. Den obigen Befund vor einer rechtlichen Freigabe aufklären und die
   Entscheidung samt Belegen dokumentieren.
3. Auch bei einem erfolgreichen Scan bleiben nicht indexierte, private,
   veränderte oder später hinzugefügte Quellen möglicherweise unerkannt. Ein
   Ergebnis kann KI-Nutzung oder fehlende Rechte nicht beweisen oder ausschließen.
