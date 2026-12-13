FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY angular.json tsconfig.json tsconfig.app.json ./
COPY src/ src/
RUN --mount=type=tmpfs,target=/workspace/node_modules \
    --mount=type=cache,target=/root/.npm <<'SH'
set -eu
npm ci --no-audit --no-fund
npm run build -- --stats-json

# Give image scanners the manifests of packages that contribute bytes to shipped JS.
node <<'JS'
const fs = require('node:fs');
const path = require('node:path');
const dist = 'dist/olympic-games-starter';
const { outputs } = JSON.parse(fs.readFileSync(path.join(dist, 'browser-stats.json')));
const packageDirs = Object.keys(require('./package-lock.json').packages)
  .filter(dir => dir.startsWith('node_modules/'))
  .sort((a, b) => b.length - a.length);
const bundled = new Set();
for (const [chunk, { inputs }] of Object.entries(outputs)) {
  if (!chunk.endsWith('.js') || !fs.existsSync(path.join(dist, 'browser', chunk))) continue;
  for (const [source, { bytesInOutput }] of Object.entries(inputs)) {
    if (!bytesInOutput || !source.startsWith('node_modules/')) continue;
    const owner = packageDirs.find(dir => source.startsWith(dir + '/'));
    if (!owner) throw new Error(`No locked package owns ${source}`);
    bundled.add(owner);
  }
}
if (!bundled.size) throw new Error('No bundled npm packages found in the browser build');
for (const dir of bundled) {
  const destination = path.join('bundle-metadata', dir);
  fs.mkdirSync(destination, { recursive: true });
  fs.copyFileSync(path.join(dir, 'package.json'), path.join(destination, 'package.json'));
}
JS
SH

FROM nginx:1.30-alpine@sha256:f0727776f9401cbf050049551a438f4a5343b007220b14c9432af54a0bb9a849
RUN apk add --no-cache --upgrade \
    'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32' 'zlib>=1.4-r0'
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /workspace/dist/olympic-games-starter/browser/ /app/
COPY --from=build /workspace/bundle-metadata/ /usr/share/olympic/bundle-metadata/
USER nginx:nginx
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
    CMD ["wget", "-q", "--spider", "http://127.0.0.1/index.html"]
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
