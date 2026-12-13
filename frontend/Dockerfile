FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace frontend --include-workspace-root=false
COPY shared shared
COPY frontend frontend
ARG BACKEND_URL=http://backend:4000
ENV BACKEND_URL=$BACKEND_URL
RUN npm run build -w frontend

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/frontend/.next/standalone ./
COPY --from=build /app/frontend/.next/static ./frontend/.next/static
# Next.js writes its image/ISR cache under .next/cache at runtime, so the non-root user must own it.
RUN mkdir -p frontend/.next/cache && chown -R node:node frontend/.next/cache
EXPOSE 3000
USER node
CMD ["node", "frontend/server.js"]
