FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace backend --include-workspace-root=false
COPY shared shared
COPY backend backend
WORKDIR /app/backend
EXPOSE 4000
USER node
CMD ["npx", "tsx", "src/index.ts"]
