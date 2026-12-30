# Notes de version — Caster

## 0.1.0 — Studio sombre

- DA studio sombre : canvas `#0E0E10`, panneaux flottants, accent bleu, thème clair assorti
- Chrome éditeur compact : 32 px, sans nom de macro dans la barre, Lab dans la titlebar
- Console bas d’éditeur : Journal, Variables, Chronologie, Comparer, Tests, Erreurs, Performances
- Journal : les lignes de run `« nom » · …` restent visibles avec le filtre Macros
- Resize console sans latence, indicateur collé au bord de la carte
- Bibliothèque : le boot release attend le dossier de config, plus d’Accueil vide au premier lancement

## Journal, Lab et chrome

- Journal d’exécution structuré : lignes parsées, recherche, suivi, journaux de debug masqués par défaut
- Laboratoire ouvrable depuis la barre titre (bouton Lab)
- Chrome éditeur : hauteur 32 px, sans pastilles Prêt / nombre d’actions

## Phase 46

- Export AutoHotkey (`.ahk`) depuis l’éditeur, avec avertissements pour les actions non traduites
- Input Lab : entraînement en plein écran (Échap pour quitter)
- Mode test : ignore le filtre processus ; saute les effets hôte (HTTP, fichiers, lancement, dialogues, `window.*`, multi-clic)

## Phase 45

- Schéma macro **v13** : `onError` goto, `maxRetries`, actions `var.copy` / `var.reset` / `var.convert` / `var.append`, contrat fonction (`paramDefaults`, `returnVars`), coords de référence
- Erreurs structurées (`ActionFailed`) et confirmation des actions système sensibles
- Variables de profil injectées au lancement ; activation de profil au premier plan
- Recorder : arrondi, relatif référence, délais courts, échantillonnage, dialogue d’édition
- Input Lab : modes Logique / Visuelle / Test réel, scrub Bézier, accélération, pas à pas
- Diagnostic : onglet Tests, masquage d’onglets, moyenne / fréquence, écarts comparateur
- Colonnes visibles du tableau d’actions

## Phase 39

- Schéma macro **v12** : modificateur Win, maintien `key.tap`, vitesse `text.type`, `onError` par action, variables listes/JSON, déclencheurs fermeture process / image / événement interne
- Relâchement auto des touches et boutons à l’arrêt / F8
- Debugger : ignorer une étape pour la session, journal valeurs + résultat, historique avec logs
- Recorder : coords relatives fenêtre, seuil de mouvement, confirmation avant insertion
- Input Lab : curseur live et zones de détection ; comparateur positions/conditions ; actions les plus lentes

## Phase 33

- Schéma macro **v11** : CPS / délai initial / jitter de délai sur `mouse.click`, retry `onError`, points d’arrêt conditionnels
- Debugger : pas à pas, exécuter jusqu’à la sélection, groupe seulement, journal durée, variables typées
- Input Lab : simulation clavier, overlay pendant la prévisualisation, comparateur d’écarts
- Catalogue : `input.until`, `mouse.moveRelative`, timers, `log.write`, `file.exists`, conditions AND/OR/NOT
- Dry-run : injection réelle jamais utilisée (`RecordingInjector`)

## Phase 27

- Workspace Linear : **bibliothèque latérale** + éditeur (plus de page Accueil)
- Charte **Lavender** (`#A99ACB` défaut, accents blue/teal swapables via CSS vars) ; library resize 190–360 ; status bar
- Exécuter / Pause / Arrêter titlebars ; dock Propriétés macro ; console script repliée par défaut
- Suppression définitive depuis le panneau ; `+` crée dans le dossier focusé

## Phase 26

- Bibliothèque : import / export JSON & ZIP, conflits hotkey, filtre type
- (UI Accueil media-rows remplacée en Phase 27 par la sidebar)

## Phase 25

- Store : checklist Partner Center (`docs/STORE.md`) + listing FR/EN prêts à coller
- Trigger **titre de fenêtre** (macros / clickers / scripts) + poller contextuel partagé
- Triggers clicker & scripts : parité horaire / FG / titre (hotkey global « dernier script » en fallback)
- Convert script→clicker : heuristiques `click` / `moveTo` → points (+ warnings)
- Scripts : `caster.listWindows` / `activateWindow` (`allowInput`)

## Phase 24

- Store / MSIX : version sync `package.json`, signature (`sign-msix.ps1`), autostart HKCU Run seul, CI MakeAppx durcie, listing FR/EN (`docs/store/`)
- Triggers macro : **horaire** puis **processus au premier plan** (poller hors hook clavier)
- Scripts : `caster.screenSize` / `readPixel` / `foregroundTitle` / `foregroundExe` (`allowInput`)
- Permissions macro : menu titlebar (réseau / process) aligné scripts
- Docs : guide liste seule + Zone Start Idle→Running ; retrait `@xyflow/react`

## Phase 22

- Feedback si l’écran clicker actif n’est plus branché
- Corbeille : purge par âge (jours) + aperçu du nombre d’éléments
- Accueil : `content-visibility` sur les longues listes
- Tests : convert soft-fail (Vitest) + dossiers imbriqués (Rust)

## Phase 21

- Accueil : surlignage recherche + « aller au dossier » parent
- Badge « Récent » cohérent (macros / clickers / scripts)
- Macro : coller plusieurs actions depuis le clipboard interne
- Script : clic console / diagnostic → jump to line
- Clicker : multi-sélection zones (supprimer / amener devant)

## Phase 20

- Convert macro↔clicker **best-effort** (`kept` / `dropped` / `warnings`, pas de hard-fail si un clic utilisable)
- Points clicker : multi-sélection + barre bulk (dupliquer / supprimer / réordonner)
- Dossiers Accueil imbriqués (`parentId`, plafond 3 niveaux)
- Journal d’exécution persisté sur disque (JSONL, cap `journalMaxLines`)
- Pref **Réduire vers tray** (`minimizeHidesToTray`) distincte de Fermer / Démarrer caché

## Phase 19

- Tray : relancer le dernier script (`lastScriptId`) ; labels `startInTray` / `closeToTray` clarifiés
- Accueil : réordonner les dossiers (DnD + `sort_order`)
- ActionList : dupliquer multi + undo groupé (delete/move/duplicate)
- Journal : `LogLevel` structuré ; filtre Erreurs/warn réel
- DisplayPopover a11y ; sélecteur d’écran dans la titlebar clicker
- Convert script→clicker (via macro intermédiaire) ; empty states journal / console script

## Phase 18

- Backup / restore bibliothèque (ZIP macros + clickers + scripts + index)
- Journal : horodatage, recherche, filtre erreurs, auto-follow
- Conversion macro↔clicker multi-points (`ClickPoint[]`)
- ActionList multi-sélection + barre bulk ; F2/Delete dossiers Accueil
- Scripts : snippets localisés, menu API élargi ; macro → clicker depuis titlebar

## Phase 17

- Accueil : Delete/Backspace → corbeille, F2 renommer ; Vider la corbeille depuis le filtre
- Prefs : runFromRequiresSelection, pastille session, warnOnUnsavedQuit, recentListMax ; doubleClickDelayMs retiré FE
- Conversion : warnings/tokens localisés ; smoke checklist sans vue graphe

## Phase 16

- Apparence : densité, accent, échelle texte, reduceMotion → AppShell
- Confirmations : prefs UI + honorées (action macro, onglet dirty, purge, reset clicker)
- Accueil / lancement : prefs exposées dans Paramètres (clic, corbeille, tri, launch, stop, auto-save)
- Polish : clear + Esc recherche Accueil ; Esc ferme le journal

## Phase 15

- Accueil : grille CSS partagée en-tête ↔ lignes (plus de vide Nom/Type)
- Tri colonnes Dernière exé et État ; libellés d’en-tête raccourcis
- Macro liste : barre de recherche locale retirée (scroll activePath conservé)

## Phase 14

- Palette Ctrl+K / CommandPalette retirée
- Hygiène : advancedUi toujours on (hors API UI), graphe macro orphelin purgé, uiLayout ignoré
- Accueil : filtre Corbeille + restauration batch ; journalMaxLines (40–500)
- Macro liste : focus activePath au run
- Scripts : presets démarrage visibles + erreurs humanisées (timeout / input / process filter)
- Conversion macro→clicker : clics curseur → CurrentCursor ; template clicker « Cible fixe limitée »
- Prefs confirmations/appearance : merge-only Phase 14 → UI Phase 16

## Qualité & plateforme

- CI GitHub Actions : typecheck + Vitest + `cargo test` caster-engine sur chaque PR
- Release sur tags `v*` : build **NSIS + MSI** + pack MSIX (`scripts/pack-msix.ps1`) + artefacts GitHub Release
- Préparation Microsoft Store : voir [`docs/STORE.md`](STORE.md) (privacy/EULA, `runFullTrust`, sideload)
- Macros schema v9 : permissions `allowNetwork` / `allowProcess` (alignées scripts)
- Boot Accueil accéléré (lazy editors, IPC home léger, show-when-ready, fenêtres overlay à la demande)

## Scripts

- Éditeur CodeMirror JS/TS, permissions, dry-run, **pas à pas** (pause avant effets de bord)
- Conversion macro ↔ script depuis Accueil et barres d’outils éditeurs

## Macros

- Éditeur **liste** seule (vue graphe retirée)

## i18n

- Bibliothèque et picker localisés FR/EN
