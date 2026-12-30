FROM python:3.13-slim
WORKDIR /srv
COPY semantic/requirements.txt /srv/requirements.txt
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.11.0 && pip install --no-cache-dir -r requirements.txt
ARG MODEL_REVISION=614241f622f53c4eeff9890bdc4f31cfecc418b3
RUN python -c "from huggingface_hub import snapshot_download; snapshot_download('intfloat/multilingual-e5-small', revision='${MODEL_REVISION}', local_dir='/model', allow_patterns=['*.json','*.txt','*.model','model.safetensors','1_Pooling/*'])"
COPY semantic /srv/semantic
RUN useradd --uid 10001 --home-dir /data semantic && mkdir /data && chown 10001:10001 /data
USER 10001
ENV SEMANTIC_MODEL_PATH=/model SEMANTIC_CACHE=/data/index.sqlite HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 HOME=/data USER=semantic
CMD ["uvicorn", "semantic.app:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--workers", "1", "--limit-concurrency", "4"]
