"""Génère de MINUSCULES modèles ONNX factices qui ont la même « forme » que YuNet et SFace.

Ils servent uniquement à tester la plomberie (noms et formes des tenseurs, ordre des canaux,
conversion des coordonnées, pavage des grandes images). Ils ne reconnaissent aucun visage :
- détecteur : « détecte » les zones très claires (un carré blanc sur fond noir = un visage) ;
- encodeur  : une projection linéaire de la couleur moyenne du visage aligné.

Usage : python3 tests/fixtures/make_fake_models.py   (nécessite le paquet `onnx`)
"""
import os
import numpy as np
import onnx
from onnx import TensorProto as T, helper as h, numpy_helper as nh

HERE = os.path.dirname(os.path.abspath(__file__))
SIZE = 640


def finish(graph, path):
    model = h.make_model(graph, opset_imports=[h.make_opsetid("", 13)])
    model.ir_version = 8
    onnx.checker.check_model(model)
    onnx.save(model, path)


def detector():
    nodes, inits, outs = [], [], []
    inits.append(nh.from_array(np.array([1 / 255], dtype=np.float32), "inv255"))
    nodes.append(h.make_node("Mul", ["input", "inv255"], ["scaled"]))
    nodes.append(h.make_node("ReduceMean", ["scaled"], ["bright"], axes=[1], keepdims=1))
    kps_row = np.array([[[-0.2, -0.1, 0.2, -0.1, 0.0, 0.0, -0.15, 0.2, 0.15, 0.2]]], dtype=np.float32)
    bbox_row = np.array([[[0.5, 0.5, np.log(4), np.log(4)]]], dtype=np.float32)
    inits.append(nh.from_array(kps_row, "kps_row"))
    inits.append(nh.from_array(bbox_row, "bbox_row"))
    for s in (8, 16, 32):
        n = (SIZE // s) ** 2
        inits.append(nh.from_array(np.array([1, n, 1], dtype=np.int64), f"shape_cls_{s}"))
        inits.append(nh.from_array(np.array([1, n, 4], dtype=np.int64), f"shape_bbox_{s}"))
        inits.append(nh.from_array(np.array([1, n, 10], dtype=np.int64), f"shape_kps_{s}"))
        nodes += [
            h.make_node("AveragePool", ["bright"], [f"pool{s}"], kernel_shape=[s, s], strides=[s, s]),
            h.make_node("Mul", [f"pool{s}", f"pool{s}"], [f"sq{s}"]),
            h.make_node("Mul", [f"sq{s}", f"sq{s}"], [f"p4{s}"]),
            h.make_node("Reshape", [f"p4{s}", f"shape_cls_{s}"], [f"cls_{s}"]),
            h.make_node("Identity", [f"cls_{s}"], [f"obj_{s}"]),
            h.make_node("Expand", ["bbox_row", f"shape_bbox_{s}"], [f"bbox_{s}"]),
            h.make_node("Expand", ["kps_row", f"shape_kps_{s}"], [f"kps_{s}"]),
        ]
    for kind, dim in (("cls", 1), ("obj", 1), ("bbox", 4), ("kps", 10)):
        for s in (8, 16, 32):
            outs.append(h.make_tensor_value_info(f"{kind}_{s}", T.FLOAT, [1, (SIZE // s) ** 2, dim]))
    graph = h.make_graph(nodes, "fake_yunet", [h.make_tensor_value_info("input", T.FLOAT, [1, 3, SIZE, SIZE])], outs, inits)
    finish(graph, os.path.join(HERE, "fake-detector.onnx"))


def embedder():
    rng = np.random.RandomState(42)
    w = rng.normal(size=(3, 128)).astype(np.float32)
    inits = [nh.from_array(np.array([1 / 255], dtype=np.float32), "inv255"),
             nh.from_array(np.array([1, 3], dtype=np.int64), "shape"), nh.from_array(w, "W")]
    nodes = [
        h.make_node("Mul", ["data", "inv255"], ["scaled"]),
        h.make_node("GlobalAveragePool", ["scaled"], ["gap"]),
        h.make_node("Reshape", ["gap", "shape"], ["flat"]),
        h.make_node("MatMul", ["flat", "W"], ["fc1"]),
    ]
    graph = h.make_graph(nodes, "fake_sface", [h.make_tensor_value_info("data", T.FLOAT, [1, 3, 112, 112])],
                         [h.make_tensor_value_info("fc1", T.FLOAT, [1, 128])], inits)
    finish(graph, os.path.join(HERE, "fake-embedder.onnx"))


if __name__ == "__main__":
    detector()
    embedder()
    print("ok")
