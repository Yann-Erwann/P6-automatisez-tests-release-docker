# Olympic Participation Tracker

Olympic affiche les participations et les médailles de cinq pays à partir du [JSON olympique fourni](src/assets/mock/olympic.json). Le site fonctionne indépendamment de l’API Workshop.

## Environnement

| Outil | Version utilisée | Référence |
| --- | --- | --- |
| Angular et Angular CLI | 22.3.3 et 22.3.1 | [Verrou npm](package-lock.json) |
| Node.js et npm | 22.23.5 et 10.9.9 | Environnement local sélectionné avec `mise` |
| Tests | Karma 6.4.4 et Chrome ou Chromium en mode headless | [Configuration Karma](karma.conf.js) |
| Serveur de l’image | Nginx 1.30 sur Alpine | [Dockerfile Olympic](../docker/olympic/Dockerfile) |

La CLI verrouillée accepte Node.js `^22.22.3 || ^24.15.0 || >=26.0.0`. Les [scripts npm](package.json) utilisent la CLI du projet. Aucune installation globale de `ng` n’est nécessaire.

## Préparer une copie locale

Depuis la **racine du dépôt**, dans Bash, copier les fichiers suivis par Git avec leur contenu actuel. Les installations et les fichiers générés restent dans la copie. Conserver ce terminal pour la suite.

```bash
copie_front=$(mktemp -d /tmp/p6-olympic.XXXXXXXX) &&
  (set -o pipefail; git ls-files -z -- front/ | tar -cf - --null -T - | tar -xf - -C "$copie_front") &&
  cd "$copie_front/front" &&
  pwd
```

Vérifier que le chemin affiché commence par `/tmp/p6-olympic.`, puis installer les dépendances du verrou, y compris les outils de développement.

```bash
mise exec node@22.23.5 -- npm ci --include=dev --no-audit --no-fund
```

## Tester et compiler

Sous Linux, Karma recherche `google-chrome` ou `google-chrome-stable`. Pour Chromium, définir `export CHROME_BIN="$(command -v chromium)"` avant les tests. Pour un navigateur installé hors du `PATH`, donner à `CHROME_BIN` le chemin absolu de son exécutable.

Karma utilise le port 9876 et le navigateur le port de débogage 9222. La suite compte cinq tests. Retrouver leur rapport JUnit XML sous `reports/` dans la copie.

```bash
mise exec node@22.23.5 -- npm test
mise exec node@22.23.5 -- npm run build
test -f dist/olympic-games-starter/browser/index.html
cmp src/assets/mock/olympic.json dist/olympic-games-starter/browser/assets/mock/olympic.json
```

Le [build Angular](angular.json) produit les fichiers du navigateur dans `dist/olympic-games-starter/browser/`. Le Dockerfile copie **le contenu de ce dossier** dans `/app/`, la racine du [serveur Nginx](nginx/nginx.conf).

## Lancer le serveur de développement

```bash
mise exec node@22.23.5 -- npm start -- --host 127.0.0.1 --port 4200
```

Ouvrir [le site local](http://127.0.0.1:4200/). Si 4200 est occupé, choisir un port libre dans la commande et dans l’URL. Vérifier les cinq pays et, pour l’Italie à Londres en 2012, **372 participants et 28 médailles**. Le navigateur doit recevoir `/assets/mock/olympic.json` avec le statut 200. Arrêter le serveur avec Ctrl+C.

## Préparer une archive npm

Dans la même copie, cette commande facultative relance le build via `prepack`, puis crée un fichier `.tgz` qui contient notamment le dossier `dist/`. Elle ne publie rien.

```bash
mise exec node@22.23.5 -- npm pack
```

## Docker et livraison

Pour lancer le site seul sur [le port 80](http://localhost/), suivre la [procédure Compose Olympic](../README.md#olympic) depuis la racine du dépôt. Le [lanceur commun](../README.md#exécuter-les-tests-en-local-avec-le-lanceur-commun) dépose ses XML dans `.artifacts/test-results/angular/`. GitHub Actions publie l’image `olympic-games` sur GHCR et les [releases Olympic](../README.md#produire-les-releases-sémantiques) sous les tags `olympic-v<version>`.
