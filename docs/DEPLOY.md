# Déploiement — Caster

Runbook pour publier Caster. La première version publique prévue est **0.1.0** (`v0.1.0`).

Canaux :

- **GitHub Releases** : installateurs NSIS + MSI, plus un MSIX de sideload.
- **Microsoft Store** : MSIX Desktop Bridge (`runFullTrust`), après identité Partner Center.

Pas d’updater Tauri. Le Store met à jour le canal Store. Le canal direct se met à jour à la main depuis les releases GitHub.

Voir aussi [`STORE.md`](STORE.md) pour la soumission Partner Center.

## Prérequis

- Windows 10/11 x64
- Node.js 20+
- Rust stable
- Visual Studio Build Tools (MSVC)
- WebView2
- Windows 10/11 SDK (`MakeAppx.exe`, `signtool.exe`) pour le MSIX

Les versions doivent rester alignées :

```powershell
powershell -File scripts/check-release-version.ps1
```

Fichiers : `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`.

## Build local

```powershell
npm ci
npm run tauri build
powershell -File scripts/pack-msix.ps1
```

Artefacts :

- `src-tauri/target/release/bundle/nsis/*.exe`
- `src-tauri/target/release/bundle/msi/*.msi`
- `src-tauri/target/release/bundle/msix/Caster_<version>_x64.msix`

`-RequirePack` fait échouer le pack si `MakeAppx.exe` est absent.

Le Publisher du manifeste est encore le placeholder `CN=SteveRothier`. Un pack **Store** doit être bloqué tant que ce CN n’est pas remplacé :

```powershell
powershell -File scripts/pack-msix.ps1 -RequirePack -StoreBuild
```

`-StoreBuild` (ou `CASTER_STORE_BUILD=1`) échoue si le placeholder est encore présent. Un pack GitHub / sideload sans ce drapeau reste possible et affiche un avertissement.

## Signature

Ne jamais committer un `.pfx` ni un mot de passe.

MSIX :

```powershell
$env:MSIX_PFX_PATH = "C:\certs\caster.pfx"
$env:MSIX_PFX_PASSWORD = "..."
powershell -File scripts/sign-msix.ps1 -MsixPath src-tauri\target\release\bundle\msix\Caster_0.1.0_x64.msix
```

Sideload de test (mode développeur, ou paquet signé) :

```powershell
Add-AppxPackage -Path .\Caster_0.1.0_x64.msix
```

Les installateurs NSIS/MSI ne sont **pas** signés Authenticode dans le workflow actuel. SmartScreen peut avertir sur le canal direct tant qu’un certificat de signature de code n’est pas configuré à part.

## Secrets GitHub

À créer dans le dépôt, uniquement si un certificat existe :

| Secret | Rôle |
|--------|------|
| `MSIX_PFX_BASE64` | PFX encodé en base64 |
| `MSIX_PFX_PASSWORD` | Mot de passe du PFX |

Sans ces secrets, le workflow de release publie le MSIX **non signé** et le note dans le corps de la release. Les secrets absents ne doivent pas faire échouer la release.

## Tag `v0.1.0`

1. Vérifier CI verte sur `main`.
2. Vérifier `powershell -File scripts/check-release-version.ps1 -Tag v0.1.0`.
3. Pousser `main` si ce n’est pas déjà fait.
4. Créer et pousser le tag :

```powershell
git tag v0.1.0
git push origin v0.1.0
```

Le workflow [`.github/workflows/release.yml`](../.github/workflows/release.yml) :

- vérifie que le tag correspond aux versions ;
- build NSIS + MSI ;
- pack le MSIX (`-RequirePack`) ;
- signe le MSIX seulement si les secrets existent ;
- joint `SHA256SUMS.txt` à la GitHub Release.

## Encore manuel

- Remplacer `CN=SteveRothier` par le Publisher CN Partner Center avant tout upload Store.
- Produire les captures listées dans [`store/CAPTURES.md`](store/CAPTURES.md).
- Remplir le questionnaire d’âge et coller la justification `runFullTrust` ([`STORE.md`](STORE.md)).
- Après publication Store, remplacer `STORE_PAGE_URL` dans [`src/legal/urls.ts`](../src/legal/urls.ts).
- Les URL privacy / EULA pointent vers les fichiers du dépôt public `main`.
