# API image. Build from the repo root:  docker build -f apps/api/Dockerfile -t veritas-api .
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
# workspace manifests first for layer caching
COPY package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN npm install --omit=dev --no-audit --no-fund --ignore-scripts -w @veritas/api -w @veritas/shared \
 && npm cache clean --force
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY samples samples
RUN mkdir -p /data/uploads && chown -R node:node /data /app/apps/api
USER node
WORKDIR /app/apps/api
ENV UPLOAD_DIR=/data/uploads PORT=4000
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "src/index.js"]
