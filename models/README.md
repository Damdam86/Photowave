# Modèles de reconnaissance faciale

**Français** · [English](README.en.md)

Deux petits modèles ONNX, exécutés **localement** par ONNX Runtime. L'application ne télécharge jamais de modèle elle-même (la seule connexion automatique est la vérification des mises à jour, désactivable).

| Fichier | Rôle | Licence |
|---|---|---|
| `face_detection_yunet_2023mar.onnx` | Détecte les visages et 5 points de repère (YuNet) | MIT |
| `face_recognition_sface_2021dec.onnx` | Calcule l'empreinte de 128 valeurs d'un visage (SFace) | Apache-2.0 |

Source : [OpenCV Zoo](https://github.com/opencv/opencv_zoo). Les fichiers `.onnx` ne sont pas versionnés dans git.

## Les obtenir

```bash
npm run models:fetch     # télécharge, vérifie, place dans ce dossier
npm run models:verify    # vérifie les fichiers déjà présents
```

Les empreintes SHA-256 sont épinglées dans `manifest.json` : tout fichier différent est refusé. Si vous ajoutez un modèle avec `"sha256": null`, la première exécution **enregistre** l'empreinte du fichier téléchargé (confiance à la première utilisation) ; vérifiez la source, puis committez `manifest.json`.

Vous pouvez aussi déposer les deux fichiers dans ce dossier, ou dans n'importe quel dossier que vous indiquez dans la page **Qui est-ce ?**.

## Pourquoi ces modèles ?

Licences permissives (utilisables dans un logiciel open source, y compris commercialement). **N'utilisez pas** les poids InsightFace « buffalo » / ArcFace publics : ils sont limités à la recherche non commerciale.
