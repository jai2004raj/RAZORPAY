"""Pure-NumPy ML pipeline fallback for lightweight serverless environments (e.g. Vercel)."""

from typing import Any, Dict, List, Optional, Tuple

import numpy as np


class NumpyPreprocessor:
    """Fit standard scaling + one-hot encoding strictly on training splits."""

    def __init__(self, numeric_cols: List[str], categorical_cols: List[str]) -> None:
        self.numeric_cols = numeric_cols
        self.categorical_cols = categorical_cols
        self.means_: Optional[np.ndarray] = None
        self.stds_: Optional[np.ndarray] = None
        self.categories_: Dict[str, List[str]] = {}
        self.feature_names_: List[str] = []

    def fit(self, rows: List[Dict[str, Any]]) -> "NumpyPreprocessor":
        num_mat = np.array(
            [[float(r[c]) for c in self.numeric_cols] for r in rows],
            dtype=np.float64,
        )
        self.means_ = num_mat.mean(axis=0)
        stds = num_mat.std(axis=0)
        self.stds_ = np.where(stds < 1e-8, 1.0, stds)

        self.categories_ = {}
        names = list(self.numeric_cols)
        for col in self.categorical_cols:
            cats = sorted({str(r[col]).lower() for r in rows})
            self.categories_[col] = cats
            names.extend(f"{col}_{cat}" for cat in cats)
        self.feature_names_ = names
        return self

    def transform(self, rows: List[Dict[str, Any]]) -> np.ndarray:
        assert self.means_ is not None and self.stds_ is not None
        num_mat = np.array(
            [[float(r[c]) for c in self.numeric_cols] for r in rows],
            dtype=np.float64,
        )
        scaled = (num_mat - self.means_) / self.stds_

        cat_parts: List[np.ndarray] = []
        for col in self.categorical_cols:
            cats = self.categories_[col]
            mat = np.zeros((len(rows), len(cats)), dtype=np.float64)
            cat_idx = {c: i for i, c in enumerate(cats)}
            for row_i, r in enumerate(rows):
                idx = cat_idx.get(str(r[col]).lower())
                if idx is not None:
                    mat[row_i, idx] = 1.0
            cat_parts.append(mat)

        if cat_parts:
            return np.hstack([scaled] + cat_parts)
        return scaled

    def fit_transform(self, rows: List[Dict[str, Any]]) -> np.ndarray:
        return self.fit(rows).transform(rows)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "numeric_cols": self.numeric_cols,
            "categorical_cols": self.categorical_cols,
            "means": self.means_.tolist() if self.means_ is not None else [],
            "stds": self.stds_.tolist() if self.stds_ is not None else [],
            "categories": self.categories_,
            "feature_names": self.feature_names_,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "NumpyPreprocessor":
        obj = cls(data["numeric_cols"], data["categorical_cols"])
        obj.means_ = np.array(data["means"], dtype=np.float64)
        obj.stds_ = np.array(data["stds"], dtype=np.float64)
        obj.categories_ = data["categories"]
        obj.feature_names_ = data["feature_names"]
        return obj


class NumpyLogisticRegression:
    """L2-regularized binary Logistic Regression trained via batch gradient descent."""

    def __init__(self, lr: float = 0.2, epochs: int = 450, reg: float = 0.01) -> None:
        self.lr = lr
        self.epochs = epochs
        self.reg = reg
        self.weights_: Optional[np.ndarray] = None
        self.bias_: float = 0.0

    def fit(self, X: np.ndarray, y: np.ndarray) -> "NumpyLogisticRegression":
        n_samples, n_features = X.shape
        self.weights_ = np.zeros(n_features, dtype=np.float64)
        self.bias_ = 0.0

        for _ in range(self.epochs):
            logits = np.clip(X @ self.weights_ + self.bias_, -30.0, 30.0)
            probs = 1.0 / (1.0 + np.exp(-logits))
            err = probs - y
            dw = (X.T @ err) / n_samples + self.reg * self.weights_
            db = float(err.mean())
            self.weights_ -= self.lr * dw
            self.bias_ -= self.lr * db
        return self

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        assert self.weights_ is not None
        logits = np.clip(X @ self.weights_ + self.bias_, -30.0, 30.0)
        pos = 1.0 / (1.0 + np.exp(-logits))
        return np.column_stack([1.0 - pos, pos])

    def to_dict(self) -> Dict[str, Any]:
        return {
            "weights": self.weights_.tolist() if self.weights_ is not None else [],
            "bias": self.bias_,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "NumpyLogisticRegression":
        obj = cls()
        obj.weights_ = np.array(data["weights"], dtype=np.float64)
        obj.bias_ = float(data["bias"])
        return obj


class _TreeNode:
    def __init__(
        self,
        *,
        prob: float,
        feature_idx: Optional[int] = None,
        threshold: Optional[float] = None,
        left: Optional["_TreeNode"] = None,
        right: Optional["_TreeNode"] = None,
    ) -> None:
        self.prob = prob
        self.feature_idx = feature_idx
        self.threshold = threshold
        self.left = left
        self.right = right

    def to_dict(self) -> Dict[str, Any]:
        if self.feature_idx is None:
            return {"prob": self.prob}
        return {
            "prob": self.prob,
            "f": self.feature_idx,
            "t": self.threshold,
            "l": self.left.to_dict() if self.left else None,
            "r": self.right.to_dict() if self.right else None,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "_TreeNode":
        if "f" not in data:
            return cls(prob=float(data["prob"]))
        return cls(
            prob=float(data["prob"]),
            feature_idx=int(data["f"]),
            threshold=float(data["t"]),
            left=cls.from_dict(data["l"]),
            right=cls.from_dict(data["r"]),
        )


class NumpyRandomForest:
    """Lightweight bootstrap-aggregated CART Gini decision tree ensemble in pure NumPy."""

    def __init__(
        self,
        n_estimators: int = 25,
        max_depth: int = 6,
        min_samples_leaf: int = 8,
        seed: int = 42,
    ) -> None:
        self.n_estimators = n_estimators
        self.max_depth = max_depth
        self.min_samples_leaf = min_samples_leaf
        self.seed = seed
        self.trees_: List[_TreeNode] = []
        self.feature_importances_: Optional[np.ndarray] = None

    @staticmethod
    def _gini(y: np.ndarray) -> float:
        if len(y) == 0:
            return 0.0
        p = float(y.mean())
        return 2.0 * p * (1.0 - p)

    def _build_tree(
        self,
        X: np.ndarray,
        y: np.ndarray,
        depth: int,
        rng: np.random.Generator,
        importances: np.ndarray,
    ) -> _TreeNode:
        prob = float(y.mean()) if len(y) > 0 else 0.5
        if depth >= self.max_depth or len(y) < 2 * self.min_samples_leaf or y.min() == y.max():
            return _TreeNode(prob=prob)

        n_samples, n_features = X.shape
        parent_gini = self._gini(y)
        best_gain = 0.0
        best_f: Optional[int] = None
        best_t: Optional[float] = None

        feat_sub = rng.choice(
            n_features,
            size=max(1, int(np.sqrt(n_features))),
            replace=False,
        )
        for f_idx in feat_sub:
            col = X[:, f_idx]
            uniq = np.unique(col)
            if len(uniq) <= 1:
                continue
            thresholds = (
                np.quantile(uniq, np.linspace(0.1, 0.9, 9))
                if len(uniq) > 10
                else (uniq[:-1] + uniq[1:]) / 2.0
            )
            for thresh in thresholds:
                left_mask = col <= thresh
                n_left = int(left_mask.sum())
                n_right = n_samples - n_left
                if n_left < self.min_samples_leaf or n_right < self.min_samples_leaf:
                    continue
                g_left = self._gini(y[left_mask])
                g_right = self._gini(y[~left_mask])
                weighted = (n_left * g_left + n_right * g_right) / n_samples
                gain = parent_gini - weighted
                if gain > best_gain:
                    best_gain = gain
                    best_f = int(f_idx)
                    best_t = float(thresh)

        if best_f is None or best_t is None:
            return _TreeNode(prob=prob)

        importances[best_f] += best_gain * n_samples
        left_mask = X[:, best_f] <= best_t
        return _TreeNode(
            prob=prob,
            feature_idx=best_f,
            threshold=best_t,
            left=self._build_tree(X[left_mask], y[left_mask], depth + 1, rng, importances),
            right=self._build_tree(X[~left_mask], y[~left_mask], depth + 1, rng, importances),
        )

    def fit(self, X: np.ndarray, y: np.ndarray) -> "NumpyRandomForest":
        rng = np.random.default_rng(self.seed)
        n_samples, n_features = X.shape
        importances = np.zeros(n_features, dtype=np.float64)
        self.trees_ = []

        for _ in range(self.n_estimators):
            idx = rng.integers(0, n_samples, size=n_samples)
            self.trees_.append(self._build_tree(X[idx], y[idx], 0, rng, importances))

        total = float(importances.sum())
        self.feature_importances_ = importances / total if total > 0 else importances
        return self

    @staticmethod
    def _predict_row(node: _TreeNode, row: np.ndarray) -> float:
        while node.feature_idx is not None and node.threshold is not None:
            if row[node.feature_idx] <= node.threshold:
                assert node.left is not None
                node = node.left
            else:
                assert node.right is not None
                node = node.right
        return node.prob

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        preds = np.array(
            [[self._predict_row(tree, row) for tree in self.trees_] for row in X],
            dtype=np.float64,
        )
        pos = preds.mean(axis=1)
        return np.column_stack([1.0 - pos, pos])

    def to_dict(self) -> Dict[str, Any]:
        return {
            "trees": [t.to_dict() for t in self.trees_],
            "feature_importances": (
                self.feature_importances_.tolist() if self.feature_importances_ is not None else []
            ),
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "NumpyRandomForest":
        obj = cls()
        obj.trees_ = [_TreeNode.from_dict(t) for t in data["trees"]]
        obj.feature_importances_ = np.array(data["feature_importances"], dtype=np.float64)
        return obj


def stratified_split(
    rows: List[Dict[str, Any]],
    y: np.ndarray,
    test_size: float = 0.20,
    seed: int = 42,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], np.ndarray, np.ndarray]:
    """Stratified train/test split using pure NumPy."""
    rng = np.random.default_rng(seed)
    pos_idx = np.where(y == 1)[0]
    neg_idx = np.where(y == 0)[0]
    rng.shuffle(pos_idx)
    rng.shuffle(neg_idx)

    n_pos_test = max(1, int(round(len(pos_idx) * test_size)))
    n_neg_test = max(1, int(round(len(neg_idx) * test_size)))
    test_idx = np.concatenate([pos_idx[:n_pos_test], neg_idx[:n_neg_test]])
    train_idx = np.concatenate([pos_idx[n_pos_test:], neg_idx[n_neg_test:]])
    rng.shuffle(train_idx)
    rng.shuffle(test_idx)

    return (
        [rows[int(i)] for i in train_idx],
        [rows[int(i)] for i in test_idx],
        y[train_idx],
        y[test_idx],
    )


def compute_binary_metrics(y_true: np.ndarray, y_prob: np.ndarray) -> Dict[str, Any]:
    """Compute Accuracy, Precision, Recall, F1, ROC-AUC, and 2x2 Confusion Matrix."""
    y_pred = (y_prob >= 0.5).astype(int)
    tp = int(((y_true == 1) & (y_pred == 1)).sum())
    tn = int(((y_true == 0) & (y_pred == 0)).sum())
    fp = int(((y_true == 0) & (y_pred == 1)).sum())
    fn = int(((y_true == 1) & (y_pred == 0)).sum())

    total = max(len(y_true), 1)
    acc = (tp + tn) / total
    prec = tp / max(tp + fp, 1) if (tp + fp) > 0 else 0.0
    rec = tp / max(tp + fn, 1) if (tp + fn) > 0 else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0

    # Exact rank-based ROC-AUC (equivalent to Mann-Whitney U)
    pos_scores = y_prob[y_true == 1]
    neg_scores = y_prob[y_true == 0]
    if len(pos_scores) == 0 or len(neg_scores) == 0:
        auc = 0.5
    else:
        diff = pos_scores[:, None] - neg_scores[None, :]
        auc = float(((diff > 0).sum() + 0.5 * (diff == 0).sum()) / (len(pos_scores) * len(neg_scores)))

    return {
        "accuracy": round(float(acc), 4),
        "precision": round(float(prec), 4),
        "recall": round(float(rec), 4),
        "f1_score": round(float(f1), 4),
        "roc_auc": round(float(auc), 4),
        "confusion_matrix": [[tn, fp], [fn, tp]],
    }
