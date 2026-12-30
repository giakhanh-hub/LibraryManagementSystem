"""Incremental, atomic, versioned index. Stores catalogue text only."""
import hashlib
import json
import os
import sqlite3
import threading
import numpy as np

MODEL = 'intfloat/multilingual-e5-small'
REVISION = '614241f622f53c4eeff9890bdc4f31cfecc418b3'
VERSION = MODEL + '@' + REVISION + ':passage-v1'


class Index:
    def __init__(self, path, encoder):
        self.encoder = encoder
        self.lock = threading.Lock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        try:
            self.db.execute('CREATE TABLE IF NOT EXISTS vectors (id INTEGER PRIMARY KEY, version TEXT, fingerprint TEXT, vector BLOB)')
            self.db.commit()
        except sqlite3.DatabaseError:
            self.db.close()
            raise

    def rank(self, books, query, threshold=0.875, rebuild=False):
        with self.lock:
            cache = {r[0]: r[1:] for r in self.db.execute('SELECT id, version, fingerprint, vector FROM vectors')}
            vectors, pending = {}, []
            for book in books:
                text = 'passage: ' + '\n'.join(book[k] for k in ('title', 'author', 'category', 'keywords', 'summary'))
                fingerprint = hashlib.sha256(text.encode()).hexdigest()
                row = cache.get(book['id'])
                if not rebuild and row and row[:2] == (VERSION, fingerprint):
                    vector = np.frombuffer(row[2], dtype=np.float32) if len(row[2]) == 384 * 4 else np.array([])
                    if vector.shape == (384,) and np.isfinite(vector).all():
                        vectors[book['id']] = vector
                        continue
                pending.append((book['id'], fingerprint, text))
            if pending:
                encoded = self.encoder([p[2] for p in pending])
                for (identifier, fingerprint, _), vector in zip(pending, encoded):
                    vector = np.asarray(vector, dtype=np.float32)
                    if vector.shape != (384,) or not np.isfinite(vector).all():
                        raise ValueError('invalid embedding')
                    vectors[identifier] = vector
            with self.db:
                for identifier, fingerprint, _ in pending:
                    self.db.execute('INSERT OR REPLACE INTO vectors VALUES (?,?,?,?)', (identifier, VERSION, fingerprint, vectors[identifier].tobytes()))
                live = set(vectors)
                for identifier in cache.keys() - live:
                    self.db.execute('DELETE FROM vectors WHERE id=?', (identifier,))
            if not vectors:
                return []
            ids = sorted(vectors)
            matrix = np.stack([vectors[i] for i in ids])
            q = np.asarray(self.encoder(['query: ' + query])[0], dtype=np.float32)
            scores = matrix @ q / np.maximum(np.linalg.norm(matrix, axis=1) * np.linalg.norm(q), 1e-12)
            return [{'id': ids[i], 'score': float(scores[i])} for i in np.argsort(-scores, kind='stable') if scores[i] >= threshold]
