FROM node:22-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY angular.json tsconfig.json tsconfig.app.json ./
COPY src/ src/
RUN --mount=type=tmpfs,target=/workspace/node_modules \
    --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund && npm run build

FROM nginx:1.30-alpine
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /workspace/dist/olympic-games-starter/browser/ /app/
USER nginx:nginx
EXPOSE 80
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
