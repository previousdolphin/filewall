# The web app and its server, for any host that runs a container and gives it a disk:
#   docker compose up        or        docker build -t filewall . && docker run -p 8080:8080 -v filewall:/data filewall
# The key is in the first lines it prints, unless you set WALL_KEY yourself.
FROM node:24-alpine AS made
WORKDIR /app
COPY package.json package-lock.json ./
# Only what the web app and the server are made of. The desktop, the tests and Cloudflare's tools stay out.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY . .
RUN node scripts/serve.mjs --build

FROM node:24-alpine
WORKDIR /app
COPY --from=made /app/dist-server ./
ENV PORT=8080 WALL_DATA=/data WALL_USER=node NODE_ENV=production
VOLUME /data
EXPOSE 8080
# It starts as root only to take over the disk, which on many hosts belongs to root, and goes on as the user node.
ENTRYPOINT ["node", "--no-warnings", "server.mjs"]
