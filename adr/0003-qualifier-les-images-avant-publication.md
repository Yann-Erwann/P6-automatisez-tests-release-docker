# ADR-0003 · Qualifier les images avant publication

| Statut | Date | Exigences |
| --- | --- | --- |
| Retenue pour la qualification CI | 2026-12-10 | CI-002, SEC-005 |

## Contexte et décision

La recette locale a identifié des alertes élevées dans Olympic et des alertes critiques dans Workshop et PostgreSQL. Construire une seconde fois après la recette rendrait le lien entre le scan et le contenu du registre dépendant de la reproductibilité du build. Publier avant le scan exposerait une image en attente de qualification. Le workflow conserve donc le manifeste OCI original jusqu’à la décision de publication.

Les tests déclenchent un workflow réutilisable par application. Le job de build a un accès en lecture au dépôt. Il contrôle le parcours HTTP sur la candidate, sa plateforme et la présence des paquets attendus dans l’inventaire. Les rapports restent consultables après un refus. Le seuil initial suspend la publication sur toute occurrence élevée ou critique, y compris sans version corrigée. Un changement de seuil ou une exception demande une décision motivée sur l’exposition et une échéance de réexamen.

Le job de publication reçoit uniquement l’archive qualifiée d’un push sur la branche par défaut. Il dispose du droit d’écriture dans GHCR et vérifie que le manifeste publié sous le tag branche-SHA conserve le digest testé. Chaque application possède son propre paquet. Une première publication nécessite que le dépôt GitHub puisse écrire ce paquet.

## Vérification

Pour une révision donnée, rapprocher les rapports JUnit, la recette Compose, le fichier `candidate.json`, les SBOM et les rapports Trivy. Pour Workshop, examiner aussi le digest du manifeste PostgreSQL de la plateforme testée. Sur une publication, lire le manifeste depuis GHCR par tag puis télécharger l’image par digest. La qualification de la release en production, dont la vérification des attestations, intervient après cette étape. [Workflow](../.github/workflows/image.yml) · [Mode d’emploi](../README.md#qualifier-et-publier-les-images-sur-ghcr)
