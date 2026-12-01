"""Checks the training script recovers the illustrative weights. Run: python tests/test_train.py"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "model"))
import train_model

res = train_model.main(["--n", "60000", "--out", os.path.join(os.path.dirname(__file__), "_out")])
assert res["auroc"] > 0.6, res["auroc"]
for f in train_model.FEATURES:
    assert abs(res["weights"][f["id"]] - f["w"]) < 0.3, (f["id"], res["weights"][f["id"]], f["w"])
print("ImmunoAgent: training test passed")
