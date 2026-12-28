# Caster

Automatisation Windows locale — **clicker** + **macros** (Tauri 2 + React + Rust). Aucune télémétrie.

## Statut

Bibliothèque unifiée (macros / presets clicker / scripts JS·TS) en **sidebar** + éditeur à droite, verrou, undo/dirty, tests Vitest + Rust, CI GitHub Actions (`.github/workflows/`).

- Guide utilisateur : [`docs/user-guide.md`](docs/user-guide.md)
- Checklist smoke : [`docs/smoke-checklist.md`](docs/smoke-checklist.md)
- Notes de version : [`docs/RELEASE.md`](docs/RELEASE.md)
- Déploiement : [`docs/DEPLOY.md`](docs/DEPLOY.md)
- Microsoft Store : [`docs/STORE.md`](docs/STORE.md)
- Index des notes de jalons : [`docs/README.md`](docs/README.md)

Windows uniquement pour hotkeys globales, capture et injection d’entrée.

## Prérequis

- Windows 10/11
- Node.js 20+
- Rust stable (`rustup`)
- [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/)
- Visual Studio Build Tools (MSVC / `link.exe`)

## Développement

```bash
npm install
npm run tauri dev
```

Hotkeys (défaut) : **F6** clicker (combo possible), **F9** macro, **F8** urgence — rebindables dans Paramètres.

## Scripts

| Commande | Rôle |
|----------|------|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (utils front) |
| `npm run test:rust` | Tests du crate `caster-engine` |
| `npm run tauri dev` | App desktop |
| `npm run tauri build` | Installateurs NSIS + MSI |
| `npm run pack:msix` | Paquet MSIX de sideload |
| `powershell -File scripts/sign-msix.ps1` | Signature MSIX (certificat local, jamais commité) |

## Structure

- `src/` — UI React (Automations / Clicker / Macros / Paramètres)
- `src/library/` — sidebar bibliothèque partagée
- `src-tauri/` — shell Tauri (tray, IPC, dialog)
- `src-tauri/crates/engine/` — moteur (clicker + MacroVm + record)
- `packages/schema/` — JSON Schema macros
- `docs/` — guide, smoke, Store, déploiement, notes de jalons

## Licence

MIT
