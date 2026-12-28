# Listing Microsoft Store — français

Textes **prêts à coller** dans Partner Center. Captures : [CAPTURES.md](CAPTURES.md) (**à produire hors repo**, non versionnées).

## Nom du produit

Caster

## Description courte (≤ 200 caractères)

Automatisation Windows 100 % locale : autoclicker et macros. Hotkeys, zones de sécurité, filtre processus. Sans télémétrie.

## Description longue

Caster aide à automatiser des tâches répétitives sur Windows — clics, raccourcis et enchaînements — **entièrement en local**.

**Fonctionnalités**

- **Clicker** : cadence CPS ou intervalle, points multi-cibles, zones Arrêt / Pause / Démarrer, overlay, filtre processus.
- **Macros** : séquenceur d’actions, capture, déclencheurs raccourci / horaire / processus / titre de fenêtre.
- **Mode test** : exécute une macro sans injecter clavier ni souris.
- **Laboratoire** : aperçu des trajectoires et des clics, depuis l’éditeur.
- **Journal** : historique d’exécution local, filtrable.
- **Import / export** : JSON, pack ZIP (macros + clickers), AutoHotkey `.ahk`.
- **Bibliothèque** : panneau latéral (favoris, récents, conversion macro ↔ clicker).

**Confidentialité**

Aucune télémétrie. Les données restent sur votre machine. Voir la politique de confidentialité et les conditions d’utilisation liées sur la page produit.

**Prérequis**

Windows 10/11 (x64), WebView2 Evergreen.

## Notes Partner Center

- Catégorie : **Productivité**
- Capacité : **Desktop Bridge / `runFullTrust`** (hooks entrée, injection, filtre processus)
- Age rating : questionnaire standard productivité (pas de contenu UGC / social)
- Prix : one-shot ou gratuit (pas d’IAP dans cette phase)
- Après création de la fiche : remplacer `STORE_PAGE_URL` dans `src/legal/urls.ts`
