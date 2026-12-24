# Politique de confidentialité — Caster

**Dernière mise à jour :** 12 octobre 2026  
**Éditeur :** SteveRothier  
**Produit :** Caster (`com.steverothier.caster`)

## Résumé

Caster est une application d’automatisation **Windows locale**. Elle **n’envoie aucune télémétrie**, analytics ou rapport de plantage à l’éditeur. Les données restent sur votre machine, sauf si **vous** configurez une macro ou un script qui contacte un serveur distant.

## Données stockées localement

Sous le répertoire de configuration de l’application (typiquement `%APPDATA%\com.steverothier.caster\`) :

- paramètres (`settings.json`) ;
- bibliothèque (macros, presets clicker) ;
- journal d’exécution (`journal.jsonl`) ;
- sauvegardes / exports que vous créez ;
- fichiers journaux techniques dans le dossier de logs de l’app.

Ces fichiers ne quittent pas votre PC sauf export manuel ou action réseau que vous avez autorisée.

## Réseau

- **Aucun** appel réseau au démarrage ou pour le fonctionnement de base de Caster.
- Les actions macro `http.request` et l’API script `caster.fetch` n’ont lieu que si vous les utilisez **et** (pour les documents récents) si la permission réseau est accordée au document.
- Les URL, en-têtes et corps de ces requêtes sont définis par vous ; Caster ne les relaie pas vers l’éditeur.

## Entrée, processus et accessibilité

Caster peut :

- enregistrer et injecter des événements clavier / souris (hooks bas niveau, `SendInput`) ;
- lister des processus / fenêtres pour le filtre « Processus » ;
- lancer des programmes via `process.run` / `caster.runProcess` lorsque la permission processus est accordée.

Ces capacités restent sur l’appareil. Elles n’impliquent pas de collecte de données par l’éditeur.

## Mises à jour

- **Microsoft Store :** mises à jour via le Store (aucun updater tiers dans le build Store).
- **Installateur GitHub (NSIS) :** mises à jour manuelles via les releases GitHub, sauf indication contraire.

## Enfants

Caster n’est pas destinée aux enfants de moins de 13 ans et ne collecte pas sciemment de données les concernant.

## Contact

Pour toute question relative à cette politique : ouvrez une issue sur le dépôt  
[https://github.com/SteveRothier/MacroEngine](https://github.com/SteveRothier/MacroEngine)  
ou contactez l’éditeur via la fiche Microsoft Partner Center / Store le cas échéant.

## Modifications

Toute mise à jour matérielle de cette politique sera publiée dans ce fichier et datée en tête de document.
