# Stage 1: Build the 3D React + Vite + Three.js Frontend
FROM node:20-slim AS frontend-builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY index.html tsconfig.json vite.config.ts tailwind.config.js postcss.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# Stage 2: Lightweight Python FastAPI + WebSocket 1v1 PvP + Gemini Vision CAD Server
FROM python:3.12-slim
WORKDIR /app

COPY server/requirements.txt ./server/requirements.txt
RUN pip install --no-cache-dir -r ./server/requirements.txt

COPY server ./server
COPY --from=frontend-builder /app/dist ./dist

ENV HOST=0.0.0.0
ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn server.vision_cad_server:app --host 0.0.0.0 --port ${PORT:-8000}"]
