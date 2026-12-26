# Face recognition models

[Français](README.md) · **English**

Two small ONNX models, run **locally** by ONNX Runtime. The app never downloads a model itself (its only automatic connection is the update check, which can be turned off).

| File | Role | License |
|---|---|---|
| `face_detection_yunet_2023mar.onnx` | Detects faces and 5 landmarks (YuNet) | MIT |
| `face_recognition_sface_2021dec.onnx` | Computes a 128-value embedding of a face (SFace) | Apache-2.0 |

Source: [OpenCV Zoo](https://github.com/opencv/opencv_zoo). The `.onnx` files are not stored in git.

## Getting them

```bash
npm run models:fetch     # downloads, verifies and places them in this folder
npm run models:verify    # verifies files already present
```

The SHA-256 hashes are pinned in `manifest.json`: any different file is rejected. If you add a model with `"sha256": null`, the first run **records** the hash of the downloaded file (trust on first use); check the source, then commit `manifest.json`.

You can also drop both files into this folder, or into any folder you select on the **Qui est-ce ?** (Who is it?) page.

## Why these models?

They have permissive licenses, usable in open source software, including commercially. **Do not use** the public InsightFace "buffalo" / ArcFace weights: they are limited to non-commercial research.
