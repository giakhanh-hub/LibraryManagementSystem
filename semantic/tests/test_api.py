import unittest
import os
from unittest.mock import patch
from fastapi.testclient import TestClient
from semantic.app import app


class ApiTests(unittest.TestCase):
    def test_busy_and_index_failure_are_retryable(self):
        import semantic.app as module
        client = TestClient(app)
        class Broken:
            def rank(self, *args):
                raise RuntimeError('private')
        with patch.dict(os.environ, {'SEMANTIC_KEY':'test'}), patch.object(module, 'index', Broken()):
            headers = {'X-Semantic-Key':'test'}
            module.gate.acquire()
            try:
                self.assertEqual(client.post('/search', json={'query':'x','books':[]},headers=headers).status_code,503)
            finally:
                module.gate.release()
            result = client.post('/search', json={'query':'x','books':[]},headers=headers)
            self.assertEqual(result.status_code,503)
            self.assertNotIn('private',result.text)

    def test_validation_authorization_and_health(self):
        client = TestClient(app)
        self.assertEqual(client.post('/search', json={'query':'x','books':[]}).status_code, 403)
        self.assertEqual(client.post('/search', json={'query':'x'*301,'books':[]}).status_code, 422)
        self.assertEqual(client.post('/search', json={'query':'x','books':[], 'email':'private'}).status_code, 422)
        self.assertEqual(client.get('/health').status_code, 503)
