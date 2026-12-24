# Packs Caster

Les **packs ZIP** sont le format d’extension / partage de Caster. Il n’y a pas de runtime plugin séparé : un pack regroupe des macros et des presets clicker déjà compris par l’application.

## Contenu

- `manifest.json` : nom, version de schéma, liste `{ kind, id }` (`macro` | `clicker`)
- documents macro / clicker embarqués

## Parcours

1. Bibliothèque → **Exporter en pack…** (sélection d’éléments)
2. Bibliothèque → **Importer un pack…** (aperçu, conflits renommés, éléments manquants)
3. IPC : `export_pack_zip` / `import_pack_zip` / `peek_pack_zip`

Les scripts JavaScript (`script.run`) ne font plus partie du schéma macro courant. Les anciennes actions `script.run` sont ignorées à la lecture.
