# M3.20 — Charte UI pro

Charte courante : [`DA.md`](DA.md) — studio sombre, accent bleu, panneaux flottants.

## Principes

- Un accent par défaut : bleu `#3B82F6` (cuivre optionnel)
- Peu de chrome : pas de glow, pas de multi-ombres
- Bibliothèque, barre d’actions et éditeur en panneaux inset
- 1 card = 1 groupe interactif ; Apparence / Général en **lignes** (`.settings-row`)
- Titlebar dense (32px), icônes actives soft sans bordure saturée
- Motion : `--dur-fast` seulement

## Tokens

| Token | Valeur |
|-------|--------|
| `--caster-radius-sm` | 8px (contrôles) |
| `--caster-radius-panel` | 12px (panneaux) |
| `--titlebar-h` | 32px |
| Titres section | `0.72rem` uppercase / letter-spacing |
| Stack réglages | `0.65rem` |
| Cards padding | `0.65rem 0.8rem` |

## Surfaces touchées

- Shell titlebar / modes
- Paramètres Clicker (rail, Apparence, Général)
- Padding cards Simple + Avancé

## Vérif

```bash
npx tsc --noEmit
npm run tauri dev
```

Clair + sombre : titlebar et Apparence restent lisibles.
