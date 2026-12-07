# Deploy on a VPS

This page puts CINEVO on a Linux VPS behind a
[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/).
The server opens no port to the internet: `cloudflared` dials out to Cloudflare,
and Cloudflare sends your visitors down that connection. The site gets HTTPS,
DDoS protection and Cloudflare's firewall, and the admin dashboard sits behind a
Cloudflare Access login of its own.

Everything is in
[`compose.vps.yaml`](https://github.com/dzaky-mhdzb/CINEVO/blob/main/compose.vps.yaml).

## What you need

- A VPS running Ubuntu 24.04 or Debian 12, with 1 vCPU and 1 GB of RAM or more.
  Building the image wants about 2 GB: add swap on a 1 GB machine.
- A domain whose DNS is on Cloudflare (its nameservers point at Cloudflare).
- A Cloudflare account. The free plan covers everything below.

The examples use `cinevo.example.com` for the site and `admin.example.com` for
the dashboard. Use your own names.

## 1. Prepare the server

Sign in over SSH, then install Docker and turn on the firewall. Only SSH needs
to be open: the tunnel goes out, nothing comes in.

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"   # sign out and back in after this
sudo ufw allow OpenSSH
sudo ufw enable
```

## 2. Get the code and fill in `.env`

```bash
git clone https://github.com/dzaky-mhdzb/CINEVO.git
cd CINEVO
cp .env.example .env
mkdir -p data && sudo chown -R 10001:10001 data
```

The container runs as user `10001`, which must own `data/`. Edit `.env`
(`nano .env`) and set at least:

```bash
NUVIO_ADMIN_EMAILS=you@example.com
NUVIO_DEFAULT_BACKEND=builtin
NUVIO_SEED_ACCOUNT=you@example.com:a-long-password   # first boot only
NUVIO_PUBLIC_URL=https://cinevo.example.com
NUVIO_ADMIN_PUBLIC_URL=https://admin.example.com
NUVIO_PINNED_ADDONS=https://...                      # your AIOStreams URL
CLOUDFLARE_TUNNEL_TOKEN=                             # step 3
```

`PORT`, `NUVIO_ADMIN_PORT` and the proxy headers are set in the compose file;
leave them out of `.env`. `.env` holds secrets (the tunnel token, the addon
URL): keep it out of anything you share. Remove `NUVIO_SEED_ACCOUNT` once the
account exists.

Moving an existing instance? Stop it, copy its whole `data/` folder into this
one (`scp -r`), and run the `chown` again. Accounts, vouchers and the session
secret come with it.

## 3. Create the tunnel

In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels**:

1. **Create a tunnel**, type **Cloudflared**, and name it `cinevo`.
2. On the install step, pick **Docker**. The command shown ends in
   `--token <long string>`: copy that string into `CLOUDFLARE_TUNNEL_TOKEN` in
   `.env`. Don't run the command itself: the compose file runs `cloudflared`.
3. Add two **public hostnames**:

   | Hostname             | Service type | URL           |
   | -------------------- | ------------ | ------------- |
   | `cinevo.example.com` | HTTP         | `cinevo:3000` |
   | `admin.example.com`  | HTTP         | `cinevo:3001` |

   Cloudflare creates the DNS records for both.

## 4. Start it

```bash
docker compose -f compose.vps.yaml up -d --build
docker compose -f compose.vps.yaml logs -f
```

The first build takes a few minutes. Once `cloudflared` logs
`Registered tunnel connection`, open `https://cinevo.example.com` and sign in
with the seeded account.

## 5. Put the dashboard behind Cloudflare Access

The dashboard already has its own sign-in. Access adds a second one at
Cloudflare's edge, so nobody can even reach that sign-in page without an email
you allowed.

In **Zero Trust → Access → Applications**, **Add an application** of type
**Self-hosted**:

- Application domain: `admin.example.com`.
- Policy: action **Allow**, include **Emails** with your admin addresses.
- Login method: **One-time PIN** (a code by email; no other setup needed).

Open `https://admin.example.com/admin` in a private window: Cloudflare asks for
your email first, then the dashboard asks for its own sign-in.

## 6. Firewall rules (optional)

CINEVO throttles sign-in and sign-up on its own (10 tries per 15 minutes per
address, 5 per email). With `ADDRESS_HEADER=cf-connecting-ip` that throttle sees
each visitor's real address. On top of it, Cloudflare can cut off a client that
floods the app. In your domain's **Security → WAF → Rate limiting rules**:

- If: hostname is `cinevo.example.com`, method is `POST`, and the URI path
  starts with `/_app/remote/` or with `/auth`.
- Rate: 50 requests per 10 seconds, counted per IP.
- Then: **Block** for 10 seconds.

Raise the rate if real users get blocked. Leave **Bot Fight Mode** off if any
app other than a browser signs in to the built-in backend: it challenges clients
that aren't browsers.

Under **SSL/TLS → Edge Certificates**, turn on **Always Use HTTPS**.

## Back up

Everything lives in `data/`: accounts, vouchers, sessions, the session secret
and every profile's library. Copy it while the app is stopped, so the SQLite
files are consistent:

```bash
docker compose -f compose.vps.yaml stop cinevo
sudo tar czf ~/cinevo-$(date +%F).tar.gz data
docker compose -f compose.vps.yaml start cinevo
```

Keep a copy off the server. The archive signs anyone in as your users, so store
it like a password.

## Update

```bash
git pull
docker compose -f compose.vps.yaml up -d --build
```

## Troubleshooting

- **`403 Cross-site remote requests are forbidden` on every form.** The app sees
  the wrong origin. Check that the public hostname's service is `HTTP` (not
  `HTTPS`) and that no **HTTP Host Header** is set under its additional
  settings.
- **Every visitor shares one sign-in budget.** `ADDRESS_HEADER` is missing:
  start from `compose.vps.yaml`, which sets it.
- **The dashboard's "Back to CINEVO" link, or the site's admin link, points at
  `:3000` or `:3001`.** Set `NUVIO_PUBLIC_URL` and `NUVIO_ADMIN_PUBLIC_URL`,
  then restart.
- **`permission denied` on `data/`.** Run `sudo chown -R 10001:10001 data`
  again.

Playback streams go from the browser straight to the stream's host (your debrid
service), not through the server or Cloudflare. Only a download that falls back
to the server's proxy passes through the tunnel.
