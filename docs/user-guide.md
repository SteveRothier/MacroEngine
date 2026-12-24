# Guide utilisateur — Caster

Caster est une application Windows locale : autoclicker et séquenceur de macros. Le workspace combine une **bibliothèque latérale** et un **éditeur** (onglets). Thème sombre Lavender par défaut (accent modifiable dans Paramètres → Apparence).

## Bibliothèque

- **Panneau gauche** (repliable) : Favoris, Récents, dossiers imbriqués ; recherche et `+ Créer` (macro / clicker / dossier).
- **Création dans un dossier** : avec un dossier focusé, `+` crée l’automation (ou un sous-dossier) directement dedans.
- **Ouverture** : clic / Entrée ouvre l’éditeur à droite ; empty state si aucun document.
- **Types** : icônes discrètes macro / clicker.
- **Suppression** : définitive depuis le menu contextuel (plus de corbeille dans le panneau).
- **Exécution** : bouton Play / Stop dans la titlebar de chaque éditeur, ou déclencheur / raccourci global.

## Clicker

- **Déclencheurs** : même palette que les macros (manuel, raccourci, horaire, processus FG, titre de fenêtre) — chip dans la titlebar.
- **Cadence** : CPS ou intervalle, mode hold/toggle, simple/double clic.
- **Zones de sécurité** : coins, bords ou rectangles custom. Actions **Arrêt**, **Pause**, **Démarrer** — la zone Démarrer **lance** une session arrêtée (Idle→Running) et **reprend** une session en pause (pause manuelle, condition pixel ou zone pause), en annulant la pause du tick courant.
- **Zones clic** : rectangles `kind: click` — le moteur clique aléatoirement ou au centre, ordre aléatoire ou séquence.
- **Overlay** : aperçu des zones sur l’écran sélectionné (distinct de l’overlay d’état flottant).
- **Écran cible** : choisir le moniteur dans la section Zones ; réglage persisté. Les coordonnées de zones et de points sont celles du bureau virtuel (origine négative possible sur un écran secondaire) ; l’échelle DPI est informative, largeur/hauteur sont déjà en pixels physiques.
- **Filtre processus** : liste allow/deny globale (Paramètres ou Clicker Avancé), plus un mode par preset dans l’onglet Entrée : `inherit` (global), `off` (ignoré), `local` (liste d’.exe propre au preset). Les ticks bloqués sont comptés dans les stats de session et journalisés (1er blocage puis tous les 100).
- **Points de clic** : saisie manuelle, **Pick** à l’écran, ou **Capturer des points** (onglet Cible) — chaque clic gauche ajoute un point, des clics répétés au même endroit augmentent son compteur, **Échap** annule la capture.
- **Modèles & presets** : modèles prêts à l’emploi (dont « Impulsion haute cadence » et « Sécurité coins seuls ») et action **Sauver comme nouveau preset** dans le menu de la barre d’outils.

## Macros

- **Bibliothèque** : créer, renommer, dupliquer, favoris, verrou. Un document peut être une **fonction** réutilisable (`function.call`).
- **Capture** : bouton Capturer ; pause/reprise sans fermer la session ; options souris seule / clavier seul ; coords absolues, relatives fenêtre ou relatives à un point de référence ; arrondi, seuil de mouvement, suppression des délais courts, échantillonnage ; dialogue d’édition avant insertion.
- **Éditeur** : liste d’actions (séquence + édition cellules) ; branches `Si` / `Tant que` avec glisser-déposer et repli. Un groupe peut être converti en fonction.
- **Déclencheurs** : manuel, raccourci, **horaire**, **processus au premier plan**, **titre de fenêtre**, fichier, presse-papiers, inactivité, **pixel**, **fermeture de processus**, **image**, **événement interne**.
- **Conditions** : comparaisons classiques ou prédicats `process.eq` / `process.contains` sur la fenêtre active.
- **Boucle** : action `control.while` avec limite `maxIterations`.
- **Processus** : action `process.run` ; `wait: false` pour lancer sans attendre ; `timeoutMs` optionnel.
- **Filtre par macro** : `processFilter` = `inherit` (global), `off`, ou `local` (+ `localProcessFilter`).
- **Clic** : répétition par nombre ou **CPS**, délai initial, variation de délai, durée de maintien, multi-clic, clic / touche en arrière-plan (`window.click` / `window.key`).
- **Clavier** : modificateur **Win**, maintien sur `key.tap`, intervalle / aléa sur `text.type`.
- **Variables** : scalaires, listes, objets JSON et dates (texte ou timestamp) ; copie, reset, conversion, append.
- **Fonctions** : paramètres nommés, valeurs par défaut, variables de retour.
- **En cas d’erreur** : arrêter, continuer, réessayer, réessayer après un délai, ou aller à un label — au niveau macro et, en option, par action. Confirmation avant arrêt / veille / suppression.
- **Debugger** : pas à pas, reprendre, exécuter jusqu’à la sélection, exécuter un groupe, ignorer temporairement une étape ; points d’arrêt éventuellement conditionnels ; journal début / fin / durée / valeurs.
- **Mode test** : exécute la macro sans injection réelle (`SendInput`) ni effets hôte (fichiers, lancement, HTTP, dialogues, focus). Le filtre processus n’attend pas le premier plan. Un run réel journalise l’attente du filtre.
- **Input Lab** : modes Logique, Visuelle et Test réel ; scrub Bézier ; durée éditable ; pas à pas ; zones liées aux actions pixel / image / OCR ; entraînement plein écran (Échap pour quitter).
- **AHK** : import `.ahk` avec aperçu ; export `.ahk` du sous-ensemble Sleep / clic / déplacement / touches / texte.
- **Packs** : export / import ZIP de macros et clickers (voir `docs/PACKS.md`).
- **Panneau bas** : Journal, Variables, Chronologie, Comparer, Tests, Erreurs, Performances (moyenne et fréquence). Onglets masquables dans Paramètres.
- **Arrêt** : F8 relâche les touches et boutons encore maintenus.

## Raccourcis par défaut

| Touche | Action |
|--------|--------|
| F6 | Clicker |
| F9 | Macro (fallback si pas de trigger dédié) |
| F8 | Arrêt d’urgence |

## Journal d’exécution

Icône presse-papiers dans la barre Macros : lignes de macro et messages clicker (démarrages, arrêts zones, etc.). L’historique d’exécution conserve les logs de chaque run.
