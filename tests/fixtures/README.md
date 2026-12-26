# Fixtures de test

- `fake-detector.onnx`, `fake-embedder.onnx` — modèles factices (voir `make_fake_models.py`) : testent la plomberie, pas la précision.
- `astronaut-256.rgb.gz` — photo d'Eileen Collins (NASA, **domaine public**, jeu de données `skimage.data.astronaut`), réduite à 256×256, pixels RGB bruts compressés. Sert au test avec les VRAIS modèles (`tests/faceRealModels.test.ts`), exécuté seulement si `npm run models:fetch` a été lancé.
