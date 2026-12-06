# UI image: build the static files with Vite, serve them with nginx. Build context is the repository root.
FROM node:22-slim AS build
RUN npm install -g pnpm@11.5.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
COPY packages/eval/package.json packages/eval/
RUN pnpm install --frozen-lockfile --filter "web..."
COPY apps/web apps/web
RUN pnpm --filter web run build

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
