# Contribuer à PhotoWave Nexus

**Français** · [English](CONTRIBUTING.en.md)

> Vous voulez seulement **utiliser** PhotoWave ? Téléchargez l'installeur : voir le [README](README.md).

## Démarrer

```bash
npm ci
npm run dev            # interface seule (navigateur, port 8080)
npm run electron:dev   # application complète
npm test               # tests (Vitest) : utilitaires fichiers, base SQLite, services
npm run build          # build de l'interface
npm run models:fetch   # modèles de reconnaissance faciale (facultatif, voir models/README.md)
```

Node 22 recommandé. L'interface existe en français et en anglais : tout texte affiché s'écrit `tr("texte français")`, et sa traduction va dans [`locales/en.json`](locales/en.json). Un test échoue s'il en manque une.

## Fabriquer un installeur en local

```bash
npm run models:fetch      # modèles de reconnaissance (sinon : npm run release:check -- --allow-missing-models)
npm run dist:linux        # ou dist:win / dist:mac (sur le système correspondant) → dossier release/
# Vérifier l'application empaquetée, comme le fait la CI :
PHOTOWAVE_SMOKE_REPORT=/tmp/smoke.json xvfb-run -a release/linux-unpacked/photowave-nexus --no-sandbox --smoke-test --user-data-dir=/tmp/pw
```


Publier une version : [`docs/PUBLIER_UNE_VERSION.md`](docs/PUBLIER_UNE_VERSION.md).

## Règles

- Tout nouveau fichier du processus principal : l'ajouter à `electron-builder.config.cjs` (liste blanche) ; `npm test` le vérifie.
- Un changement = une branche + une pull request courte, avec un test quand c'est possible.
- Tout nouveau canal IPC : l'ajouter **à la fois** dans `electron.cjs` (handler) et dans la liste blanche de `preload.cjs`, valider les entrées côté processus principal.
- Toute écriture sur les fichiers de l'utilisateur passe par `fsSafe.cjs` (jamais d'écrasement, jamais de sortie du dossier).
- Pas de fichier généré, de base de données, de photos réelles ni d'export de conversation dans le dépôt. **Dans les tests et les exemples, uniquement des personnes inventées** : jamais de noms ni de dates de votre famille.
- `npm run typecheck` et `npm run lint` doivent passer sans erreur. Les avertissements restants sont une dette connue : ne pas en ajouter.

## Feuille de route

Les idées et les priorités se discutent dans les *Issues* du dépôt. Pour un changement important, ouvrez un ticket avant de coder.

## Licence des contributions

En proposant une modification, vous acceptez qu'elle soit publiée sous la licence du projet, [AGPL-3.0](LICENSE), et vous confirmez avoir le droit de la partager.
