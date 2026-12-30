import tempfile
import unittest
import numpy as np
from semantic.index import Index


class IndexTests(unittest.TestCase):
    def test_incremental_delete_restart_and_corrupt_vector(self):
        calls = []
        def encode(texts):
            calls.extend(texts)
            result = np.zeros((len(texts), 384), dtype=np.float32)
            result[:, 0] = 1
            return result
        book = dict(id=1, title='Xác suất', author='', category='', keywords='', summary='')
        with tempfile.TemporaryDirectory() as folder:
            path = folder + '/index.sqlite'
            index = Index(path, encode)
            self.assertEqual(index.rank([book], 'thống kê')[0]['id'], 1)
            calls.clear()
            index.rank([book], 'thống kê')
            self.assertEqual(len(calls), 1)
            index.db.close()
            index = Index(path, encode)
            calls.clear()
            index.rank([book], 'x')
            self.assertEqual(len(calls), 1)
            index.rank([dict(book, summary='sửa')], 'x')
            self.assertEqual(len(calls), 3)
            index.db.execute("UPDATE vectors SET vector=x'00'")
            index.db.commit()
            index.rank([book], 'x')
            index.rank([], 'x')
            self.assertEqual(index.db.execute('SELECT COUNT(*) FROM vectors').fetchone()[0], 0)
            index.db.close()


if __name__ == '__main__':
    unittest.main()
