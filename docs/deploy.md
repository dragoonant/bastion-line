# Deploying Bastion Line (D35: LAN only today, deploy-ready)

The game is played on this PC and the home network. This page is for the day it should run somewhere else: one container that serves the built game and the match server on one port. Nothing here was set up on any host, no account was made and no secret is stored in the repo. Owner credit: evilgouki.

## What is in the box
- `Dockerfile`: two stages. The build stage runs `npm ci`, `npm run build` (the client, into `dist/`) and `npm run build:server` (the match server bundled into one file, `server/build/server.mjs`). The runtime stage is `node:22-bookworm-slim` with only `dist/` and `server.mjs`: no `node_modules`, no source. It runs as the unprivileged `node` user and has a `HEALTHCHECK` on `/health`.
- `docker-compose.yml`: the same image for a local run, with a named volume for the data and the port bound to this machine only.
- `.dockerignore`: keeps local data, art sources, tests and docs out of the image.

One port carries everything: the page (`/`), the WebSocket (`/ws`), `/health`, `/api/leaderboard`, `/api/info`. The container speaks plain HTTP. **HTTPS is the host's job:** put the host's proxy or load balancer in front; the page then opens `wss://` to the same address by itself.

## Settings (environment)
| Variable | Default in the image | Meaning |
|---|---|---|
| `BL_PORT` (or `PORT`) | `5295` | the port to listen on. Many hosts set `PORT` for the container; `BL_PORT` wins when both are set, so remove `BL_PORT` from the image's defaults there or set it to the same number |
| `BL_HOST` | `0.0.0.0` | the address to bind. Outside a container the default is `127.0.0.1` |
| `BL_DATA` | `/data` | accounts, collections, decks, ratings, missions and stored matches (JSON files). **Mount a persistent volume here** or everything is lost when the container is replaced |
| `BL_DIST` | `/app/dist` | the built client |
| `BL_ALLOW_ORIGINS` | empty | extra page origins allowed to open the socket and read `/health`, comma-separated (`https://example.org,https://www.example.org`). The page the server itself serves is always allowed, so this is only for a client hosted elsewhere |
| `BL_TRUST_PROXY` | off | set to `1` only behind a proxy that sets `X-Forwarded-For`; the sign-in throttles then count the visitor's address, not the proxy's |
| `BL_QUIET` | off | `1` turns the console lines off |

The origin check compares the browser's `Origin` with the request's `Host`. A proxy must pass the original `Host` header through (most do by default) and must allow WebSocket upgrades on `/ws`. If the page loads but "Online" cannot connect, that is the first thing to look at; the second is `BL_ALLOW_ORIGINS`.

Health: `GET /health` answers `200` and `{ "ok": true, ... }` with counts of matches, players and accounts.

## Run it locally in a container
1. Install Docker Desktop (not installed on the development PC when this was written: see "What was tested").
2. `docker compose up --build`
3. Open `http://localhost:5295/`. Data is in the `bastion-data` volume: `docker compose down` keeps it, `docker compose down -v` deletes it.
4. For a second machine on the home network, change the port line to `"5295:5295"` and allow it on private networks when Windows asks.

Without compose: `docker build -t bastion-line .` then `docker run --rm -p 127.0.0.1:5295:5295 -v bastion-data:/data bastion-line`.

## On a host
The server keeps all accounts in memory and in one folder, so run **exactly one instance** with **one persistent volume**. No autoscaling, no second region. A match lives in that process: a restart or a redeploy ends the matches in progress (accounts and collections survive).

### A. Any Linux machine with Docker (a rented VPS, a home server)
1. Copy the repo there (or build the image elsewhere and push it to a registry you already use).
2. `docker compose up -d --build`. Leave the port bound to `127.0.0.1`.
3. Put a web server in front for HTTPS, proxying to `127.0.0.1:5295` with WebSocket upgrades. With Caddy the whole site file is two lines (`your.domain {` / `reverse_proxy 127.0.0.1:5295` / `}`) and it gets the certificate itself; nginx needs the usual `Upgrade` and `Connection` headers on `/ws` and `proxy_set_header Host $host`.
4. Set `BL_TRUST_PROXY: "1"` in the compose file, since every visitor now arrives from the proxy.
5. Back up the volume (it is a folder of JSON files; `accounts.json` is the one that matters).

### B. A container platform with volumes (Fly.io is the example)
1. Create an app from this folder with the platform's own tool; it finds the `Dockerfile`.
2. Create one volume and mount it at `/data`.
3. Tell the platform the internal port is `5295` (or set `BL_PORT` to the port it expects), and use `/health` as the HTTP health check.
4. Keep it at one machine, and turn off "stop when idle" if you want matches to survive a quiet minute: the platform's proxy gives HTTPS and passes WebSockets.
5. Set `BL_TRUST_PROXY=1`.

### C. A "web service from a Dockerfile" platform (Render is the example)
1. New web service from the repository, runtime Docker.
2. Add a persistent disk mounted at `/data`. Without a disk these platforms wipe the folder on every deploy.
3. The platform sets `PORT`: either clear `BL_PORT` in the service's environment so `PORT` is used, or set `BL_PORT` to the same number. Health check path `/health`.
4. One instance. Set `BL_TRUST_PROXY=1`.

Free tiers that put the service to sleep will drop the matches in progress and every open connection when they do. The names above are examples of each kind of host, not recommendations; their menus change, so follow the host's own current guide for the clicks.

## Before it faces the internet
The server was built for a home network (see "Security limits" in `docs/status/M4-server.md`). Behind HTTPS the passphrases and tokens are no longer readable in transit, which was the largest gap. What remains:
- Sign-up is open to anyone who can reach it, throttled per address only. There is no email, no password reset and no moderation or ban tool.
- Guests are free to make. Ranked needs a passphrase account, which is also free: a rating can still be restarted by making a new account.
- Accounts sit unencrypted in `accounts.json` (passphrases as scrypt hashes, sessions as SHA-256 hashes).
- One process and no horizontal scaling. The soak ran 20 concurrent matches at about 5% of one core; more than that has not been measured.
- A timing press is judged with the server-measured round trip (up to 200 ms): fair on a home network, looser across the internet.

## What was tested, and what was not
- **Docker itself was not available on the development PC** (`docker` is not installed), so the image was not built and the container was not run. The `Dockerfile` and `docker-compose.yml` are untested as files.
- What the runtime stage contains was tested by hand in its place: `npm run build:server`, then a folder holding only `server.mjs` and the built `dist/`, started with plain `node server.mjs` and the image's environment variables (`BL_PORT`, `BL_HOST`, `BL_DATA`, `BL_DIST`, `BL_ALLOW_ORIGINS`), away from the repo and its `node_modules`. The results are in `docs/status/M4-server.md`, section 13.
- First thing to do on a machine with Docker: `docker compose up --build`, open the page, and run `npx tsx tools/server/bot.ts --url ws://localhost:5295/ws --fill-ai` from the repo to see a match start and finish against the container.
