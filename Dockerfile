# Bastion Line: the built game and its match server in one container, on one port.
# Plain HTTP and WebSocket inside; HTTPS is the host's job (its proxy or load balancer in front).
#
#   docker build -t bastion-line .
#   docker run --rm -p 5295:5295 -v bastion-data:/data bastion-line

# ---- build: the client (dist/) and the server bundled into one file ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm run build:server

# ---- runtime: Node, the bundle, the built client. No node_modules, no source. ----
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    BL_HOST=0.0.0.0 \
    BL_PORT=5295 \
    BL_DATA=/data \
    BL_DIST=/app/dist
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/server/build/server.mjs ./server.mjs
# accounts, collections and stored matches live here: mount a volume or they are lost with the container
RUN mkdir -p /data && chown -R node:node /data /app
VOLUME ["/data"]
USER node
EXPOSE 5295
HEALTHCHECK --interval=30s --timeout=4s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.BL_PORT||process.env.PORT||5295)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
