# Microsoft Store — guide de soumission Caster

## Identité

| Champ | Valeur |
|-------|--------|
| Nom | Caster |
| Identifiant Tauri / package | `com.steverothier.caster` |
| Éditeur (display) | SteveRothier — **copier le CN exact** depuis Partner Center → Identité du compte |
| Publisher manifeste | `CN=…` Partner Center (remplacer le placeholder `CN=SteveRothier` dans [`scripts/msix/AppxManifest.xml`](../scripts/msix/AppxManifest.xml) **avant** upload) |
| Version bundle | `package.json` → MSIX `major.minor.patch.0` |
| Catégorie | Productivité |
| Capacité | **Desktop Bridge / `runFullTrust`** (obligatoire) |

Listing FR/EN + captures : [`docs/store/`](store/) (textes prêts à coller ; **captures à produire hors repo**). Partage d’automations : [`docs/PACKS.md`](PACKS.md).

## Parcours Partner Center (ordre recommandé)

1. Compte développeur + créer l’app `Caster` / identity `com.steverothier.caster`.
2. Copier le **Publisher CN** → mettre à jour `AppxManifest.xml` + rebuild MSIX.
3. Coller descriptions FR/EN depuis [`docs/store/LISTING_FR.md`](store/LISTING_FR.md) / [`LISTING_EN.md`](store/LISTING_EN.md).
4. Remplir age rating (productivité, pas d’UGC / social / pubs enfants).
5. Joindre justification `runFullTrust` (texte ci-dessous).
6. Uploader le MSIX signé (ou laisser Partner Center signer selon le flux).
7. Smoke sideload local (checklist plus bas) avant soumission.
8. Après fiche publiée : remplacer `STORE_PAGE_URL` dans [`src/legal/urls.ts`](../src/legal/urls.ts).

## Pourquoi `runFullTrust`

Caster n’est pas compatible avec le sandbox MSIX classique :

- hooks clavier / souris bas niveau (`WH_KEYBOARD_LL`, `WH_MOUSE_LL`) ;
- injection d’entrée (`SendInput`) ;
- overlays natifs / fenêtres always-on-top transparentes ;
- énumération de processus pour le filtre Processus ;
- lancement de processus et HTTP **uniquement** si permissions document accordées.

**Justification type (Partner Center)** : application d’automatisation locale sans télémétrie ; accès entrée et processus nécessaires au produit ; données utilisateur locales uniquement ; pas de contournement anti-triche ciblé.

## Documents légaux

- Politique de confidentialité : [`docs/legal/PRIVACY.md`](legal/PRIVACY.md)  
  URL publique : https://github.com/SteveRothier/MacroEngine/blob/main/docs/legal/PRIVACY.md
- Conditions d’utilisation : [`docs/legal/EULA.md`](legal/EULA.md)  
  URL publique : https://github.com/SteveRothier/MacroEngine/blob/main/docs/legal/EULA.md

Ces URLs sont exposées dans **Paramètres → À propos**.

## Build (local / CI)

```bash
npm ci
npm run tauri build
powershell -File scripts/pack-msix.ps1 -RequirePack -StoreBuild
powershell -File scripts/sign-msix.ps1 -MsixPath src-tauri\target\release\bundle\msix\Caster_<version>_x64.msix
```

`pack-msix.ps1` injecte `Identity Version` depuis `package.json`. `-RequirePack` échoue si MakeAppx est absent. `-StoreBuild` (ou `CASTER_STORE_BUILD=1`) échoue tant que le Publisher est encore `CN=SteveRothier`.

Sur tags `v*`, [`.github/workflows/release.yml`](../.github/workflows/release.yml) pack un MSIX de sideload (`-RequirePack`, sans `-StoreBuild`) et le signe **seulement** si les secrets `MSIX_PFX_BASE64` et `MSIX_PFX_PASSWORD` existent. Sinon le MSIX GitHub reste non signé et la release le indique. Runbook complet : [`DEPLOY.md`](DEPLOY.md).

### Sideload de test (smoke)

1. Mode développeur Windows (ou cert de test).
2. `Add-AppxPackage -Path .\Caster_<version>_x64.msix`
3. Cocher :
   - [ ] Lancement
   - [ ] Hotkeys globales
   - [ ] Autostart → `HKCU\...\Run\Caster`
   - [ ] Permissions macro réseau/process
   - [ ] Liens À propos (privacy / EULA / mises à jour)

## Autostart

- **NSIS** : `Startup\Caster.cmd`
- **MSIX** : `HKCU\...\Run\Caster` uniquement (pas de `StartupTask` Appx)

## Canal d’install

`store` | `direct` | `dev` — bouton Mises à jour → Store (placeholder) ou GitHub Releases.

**Post-listing :** remplacer le placeholder `STORE_PAGE_URL` dans [`src/legal/urls.ts`](../src/legal/urls.ts) par l’URL `apps.microsoft.com/detail/...` réelle.

## Checklist certification (soumission)

- [ ] Compte Partner Center + **Publisher CN** aligné manifeste
- [ ] Privacy + EULA HTTPS accessibles
- [ ] `runFullTrust` + texte de justification collé
- [ ] MSIX packé avec `-StoreBuild` + signé + smoke sideload OK
- [ ] Age rating / questionnaire
- [ ] Descriptions FR/EN collées ([`docs/store/`](store/))
- [ ] Captures produites ([`CAPTURES.md`](store/CAPTURES.md) — hors repo)
- [ ] Pas d’updater Tauri sur build Store
- [ ] Prix one-shot ou gratuit (pas d’IAP)
- [ ] Après publication : `STORE_PAGE_URL` mis à jour + commit

## CSP

`app.security.csp` restreint le WebView aux origines `self` / IPC Tauri.
