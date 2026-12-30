import hmac
import logging
import os
import threading
import sqlite3
from pathlib import Path
from fastapi import FastAPI, HTTPException, Header
from starlette.responses import JSONResponse
from pydantic import BaseModel, Field, ConfigDict
from .index import Index, MODEL, REVISION

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
gate = threading.BoundedSemaphore(1)
GATE_WAIT = 1.5  # seconds; PHP gives up after 3
index = None


@app.middleware('http')
async def bound_request(request, call_next):
    if request.method == 'POST':
        size = 0
        chunks = []
        async for chunk in request.stream():
            size += len(chunk)
            if size > 8 * 1024 * 1024:
                return JSONResponse({'detail':'catalogue too large'}, status_code=413)
            chunks.append(chunk)
        request._body = b''.join(chunks)
    return await call_next(request)


class Book(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: int = Field(gt=0)
    title: str = Field(max_length=1000)
    author: str = Field(max_length=1000)
    category: str = Field(max_length=1000)
    keywords: str = Field(max_length=4000)
    summary: str = Field(max_length=20000)


class Search(BaseModel):
    model_config = ConfigDict(extra='forbid')
    query: str = Field(min_length=1, max_length=300)
    books: list[Book] = Field(max_length=10000)
    rebuild: bool = False


def load():
    global index
    try:
        import torch
        from sentence_transformers import SentenceTransformer
        torch.set_num_threads(int(os.getenv('SEMANTIC_THREADS', '2')))
        model = SentenceTransformer(os.getenv('SEMANTIC_MODEL_PATH', MODEL), revision=REVISION, device='cpu', trust_remote_code=False, local_files_only=True)
        model.max_seq_length = 512
        path = Path(os.getenv('SEMANTIC_CACHE', '.local/semantic-index.sqlite'))
        path.parent.mkdir(parents=True, exist_ok=True)
        encoder = lambda texts: model.encode(texts, batch_size=16, normalize_embeddings=True, show_progress_bar=False)
        try:
            index = Index(str(path), encoder)
            if index.db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                raise sqlite3.DatabaseError('invalid cache')
        except sqlite3.DatabaseError:
            if index is not None:
                index.db.close()
                index = None
            path.replace(path.with_suffix('.corrupt'))
            index = Index(str(path), encoder)
    except Exception:
        logging.error('semantic_model_unavailable')


@app.on_event('startup')
def startup():
    threading.Thread(target=load, daemon=True).start()


@app.get('/health')
def health():
    if index is None:
        raise HTTPException(503, 'not ready')
    return {'ready': True, 'model': MODEL, 'revision': REVISION}


@app.post('/search')
def search(body: Search, x_semantic_key: str = Header(default='')):
    key = os.getenv('SEMANTIC_KEY', '')
    if not key or not hmac.compare_digest(key, x_semantic_key):
        raise HTTPException(403, 'forbidden')
    if index is None or not gate.acquire(timeout=GATE_WAIT):
        raise HTTPException(503, 'not ready or busy')
    try:
        if not body.query.strip() or len({b.id for b in body.books}) != len(body.books):
            raise HTTPException(422, 'invalid query or duplicate id')
        return {'items': index.rank([b.model_dump() for b in body.books], body.query.strip(), float(os.getenv('SEMANTIC_THRESHOLD', '0.875')), body.rebuild)}
    except HTTPException:
        raise
    except Exception:
        logging.error('semantic_index_failure')
        raise HTTPException(503, 'index unavailable') from None
    finally:
        gate.release()
