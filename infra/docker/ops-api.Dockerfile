# Build from the repo root: docker build -f infra/docker/ops-api.Dockerfile .
FROM node:22-bookworm-slim AS build
ENV CI=true
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm turbo run build --filter=@autonoma/ops-api... \
 && pnpm --filter @autonoma/ops-api deploy --prod --legacy /out

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out ./
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
