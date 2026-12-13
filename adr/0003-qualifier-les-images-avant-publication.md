# ADR-0003 · Qualifier les images avant publication

| Statut | Date | Exigences |
| --- | --- | --- |
| Mise en œuvre et vérifiée sur GHCR | 2026-12-10 | CI-002, SEC-005 |

## Contexte et décision

La recette locale a identifié des alertes élevées dans Olympic et des alertes critiques dans Workshop et PostgreSQL. Construire une seconde fois après la recette rendrait le lien entre le scan et le contenu du registre dépendant de la reproductibilité du build. Publier avant le scan exposerait une image en attente de qualification. Le workflow conserve donc le manifeste OCI original jusqu’à la décision de publication.

Après les tests, le workflow réutilisable construit les candidates `linux/amd64`, enregistre les digests et vérifie les parcours HTTP. Deux jobs reprennent les mêmes archives. **Trivy et SBOM** contrôle l’inventaire des paquets et compte les vulnérabilités des images. **DAST ZAP passif** observe les réponses HTTP. Une occurrence élevée ou critique dans une image suspend la publication du lot, y compris en l’absence de correctif. Les rapports restent consultables après un refus. [Qualification des candidates](../.github/workflows/reusable-container.yml) · [Politique de publication](0005-controler-la-publication-des-images.md)

Sur un push qualifié de la branche par défaut, le job de publication dispose du droit d’écriture dans GHCR. Il publie Olympic, l’API Workshop et PostgreSQL sous le tag `b-<branche>-<sha>`, vérifie chaque manifeste par tag et par digest, puis répète la recette HTTP avec les images téléchargées. [Workflow de publication](../.github/workflows/reusable-release.yml)

## Image d’exécution Workshop en CI

Le 13 décembre 2026, pour CI-002 et SEC-005, le [rapport Trivy de Workshop](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/49043333701/job/150855421680) attribue 71 occurrences aux paquets Ubuntu de l’image finale. Changer le runner ou le JDK de compilation laisserait ces paquets dans la candidate. La CI conserve donc la compilation Gradle et utilise [Temurin 21 Alpine à l’exécution](../docker/workshop/Dockerfile). Le build local et la CI partagent le même Dockerfile. Le fichier Compose est conservé.

La CI doit vérifier sur Alpine la sonde HTTP, la connexion PostgreSQL, la création et la relecture d’un atelier, ainsi que l’inventaire des paquets et des JAR. La recette couvre la compatibilité du parcours testé avec musl. Les [avis consultés par Trivy](https://trivy.dev/docs/latest/guide/scanner/vulnerability/) varient selon la distribution. Comparer les composants livrés et les résultats des deux images avec les mêmes bases avant de conclure sur leur exposition.

## Vérification

Le 13 décembre 2026, sur deux constructions locales `linux/amd64` du même WAR, Trivy 0.77.0 a inventorié 76 composants Java dans chaque image. Avec les mêmes bases, il a relevé 71 occurrences sur 136 paquets Ubuntu et aucune sur les 78 paquets Alpine. L’API Alpine a créé et relu un atelier avec PostgreSQL. Les 12 requêtes de la recette ZAP ont produit les réponses attendues. La publication sur GHCR et le décompte dans Code Scanning restent à vérifier après intégration.

Le 10 décembre 2026, les trois manifestes relus depuis GHCR pour `e0c1c5f` avaient les digests des candidates testées. La recette a retrouvé le JSON olympique et créé puis relu un atelier avec PostgreSQL. Le bilan relie chaque image publiée à son contrôle. L’ADR-0005 consigne la vérification des signatures et des attestations de cette livraison. [Bilan de livraison](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48541470963/job/149137810149) · [ADR-0005](0005-controler-la-publication-des-images.md#vérification)
