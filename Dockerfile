FROM node:22-slim

WORKDIR /app

# Skip heavy Chromium binary download during cloud build (Apify Cloud & Raw Paste work out of the box)
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV TZ=Asia/Dubai
ENV NODE_ENV=production

# Copy package manifests first for layer caching
COPY package.json ./
COPY backend/package.json backend/package-lock.json ./backend/
COPY frontend/package.json frontend/package-lock.json ./frontend/

# Install dependencies
RUN npm --prefix backend ci --omit=dev && npm --prefix frontend ci

# Copy application source
COPY backend ./backend
COPY frontend ./frontend

# Build React frontend into frontend/dist (served automatically by Express backend)
RUN npm --prefix frontend run build

EXPOSE 4000

CMD ["node", "backend/src/server.js"]
