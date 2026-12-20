FROM python:3.12-slim

WORKDIR /app

# Build context is makerspace_backend/ (Render rootDir).
COPY server.py ./server.py
COPY model_files.py ./model_files.py
COPY ttl_cache.py ./ttl_cache.py
COPY snapshot_pusher.py ./snapshot_pusher.py
RUN mkdir -p /app/data

ENV MAKERSPACE_API_PORT=8787
ENV MAKERSPACE_API_HOST=0.0.0.0
EXPOSE 8787

CMD ["python3", "server.py"]
