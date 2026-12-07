# Install

CINEVO runs as one Docker container for `linux/amd64` or `linux/arm64`. No image
is published: build it from this repository. There is no database to provision,
but mount a volume on `/app/data`. The app keeps everything there, in SQLite:
accounts, sessions, vouchers, and each profile's library, watch progress and
history. Without it, a restart loses all of that. One container per data
directory.

## Build the image

```bash
git clone https://github.com/dzaky-mhdzb/CINEVO.git
cd CINEVO
docker buildx build -t cinevo:latest .
```

Or through the bake definition, which also tags it with `$TAG`:

```bash
docker buildx bake app
```

## Docker run

```bash
docker run -p 3000:3000 -p 3001:3001 \
  -v ./data:/app/data \
  -e NUVIO_DEFAULT_BACKEND=builtin \
  -e NUVIO_SEED_ACCOUNT=admin:change-me \
  -e NUVIO_ADMIN_EMAILS=admin@cinevo.local \
  -e NUVIO_ADMIN_PORT=3001 \
  cinevo:latest
```

The site is on `:3000` and the admin dashboard on `:3001`. Change the seed
password before anything else; [First run](first-run) goes on from there.

It works on any URL as is, plain HTTP included. Put HTTPS in front before it
leaves your network, and keep the admin port off the internet. See
[Configuration](configuration).

## Docker Compose

```yaml
services:
  cinevo:
    image: cinevo:latest
    restart: unless-stopped
    ports:
      - 3000:3000
      # The admin dashboard. Publish it only where you can reach it.
      - 127.0.0.1:3001:3001
    volumes:
      # Accounts, sessions and everyone's data. Back it up.
      - ./data:/app/data
    env_file: .env
    environment:
      # Behind a reverse proxy that terminates HTTPS. See Configuration.
      PROTOCOL_HEADER: x-forwarded-proto
      HOST_HEADER: x-forwarded-host
    healthcheck:
      interval: 30s
      retries: 3
      start_period: 5s
      test: ["CMD", "curl", "-fsS", "http://localhost:3000/api/health"]
      timeout: 30s
```

Keep the account and addon settings in `.env` (see `.env.example`): an addon URL
often carries its configuration, a debrid key included, so it does not belong in
a file you share. Then open the site at the HTTPS address your proxy serves.

On a VPS, [Deploy on a VPS](deploy-vps) runs it behind a Cloudflare Tunnel
instead, with `compose.vps.yaml`: no open port, and Cloudflare Access in front
of the dashboard.

## What is in the image

The runtime layer is `debian:bookworm-slim`, `curl` for the health check, and
one binary. The build compiles the SvelteKit app with the Bun runtime embedded
into a self-contained `/app/dist/server` via
[`@sveltejs/adapter-bun`](https://svelte.dev/docs/kit/adapter-bun), so the image
ships no Bun install and no `node_modules`. It runs as an unprivileged user (uid
10001).

`GET /api/health` answers 200 while the server is up. The image's `HEALTHCHECK`
curls it; orchestrators can probe it directly.

## Upgrading

Pull the repository, build the image again and restart the container. The data
volume carries over; migrations run on boot. Back the volume up first.

## Without Docker

```bash
bun install
bun run build
bun run start   # serves ./build/server on :3000
```

Bun is the only prerequisite. `bun run start` reads `.env` from the working
directory. See [Development](development) for the dev server.
