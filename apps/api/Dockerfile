# Build from repo root: docker build -f apps/api/Dockerfile .
FROM oven/bun:1.3.14
WORKDIR /app
ENV NODE_ENV=production
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN bun install --frozen-lockfile --production --filter @codeline/api
COPY apps/api apps/api
WORKDIR /app/apps/api
USER bun
EXPOSE 3001
CMD ["bun", "src/index.ts"]
