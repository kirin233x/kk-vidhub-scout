# KK VidHub Scout

[中文指南](README.md)

Self-host the Scout portal and an Emby-compatible player endpoint. You need Docker with a recent Compose plugin, a 115 account and your own OpenAI-compatible model API key. The model provider and 115 may charge for their services.

For a source package, open the directory containing `docker-compose.yml` and run the following commands. Compose builds both application images locally. It needs access to Docker Hub, GHCR for PanSou and the npm registry. Bundles with `images.tar` include separate instructions for loading images.

```sh
docker compose up -d --wait
docker compose ps
```

1. Open [setup](http://127.0.0.1:13015/setup) on the host. Create a username and password and enter your model key. The admin page uses the same password.
2. Scan the QR code with the 115 app. Choose a login type that is unused on your other devices. If you skip this step, connect the drive later in Settings. The first-run wizard cannot overwrite saved credentials or model settings.
3. On a trusted LAN, add an Emby server in VidHub or Infuse using HTTP, the Docker host's LAN IP and port `13016`. Use your setup credentials or the dedicated player token from settings.

The admin endpoint binds to loopback. On a NAS, forward it via SSH using `ssh -N -L 13015:127.0.0.1:13015 user@nas`. The player endpoint listens on all IPv4 interfaces by default. Restrict it with a firewall or set `EMBY_BIND` to the desired host interface. Set `EMBY_HOST` to show its address in the wizard. Copy `.env.example` to `.env` only if you need overrides. Keep HTTP endpoints off the public internet.

Search results include metadata for titles that are still missing. Play a title to request acquisition and refresh the progress libraries or [activity page](http://127.0.0.1:13015/activity). Availability and transfer times depend on external services. Search queries may reach metadata providers, public search engines and the configured model. Use only resources you are authorized to access.

Keep the same Compose project name across upgrades. Back up the `pgdata` and `mediary-data` volumes and your private `.env`. Never share them. Do not run `docker compose down -v` unless intentionally deleting all data. For a source update, replace the application files and run `docker compose up -d --build --wait`.

For existing named volumes left by a root-based image, back up the volume first. If the new web process cannot write to `/app/data`, run `docker compose exec --user root web chown -Rh --from=0:0 node:node /app/data` once. Fresh installations need no permission changes.

Based on [Mediary Scout](https://github.com/fancydirty/mediary-scout) and [PanSou](https://github.com/fish2018/pansou). See [LICENSE](LICENSE).

## Published images

The [release workflow](https://github.com/kirin233x/kk-vidhub-scout/actions/workflows/docker.yml) checks the web and proxy digests and revision labels on Linux amd64 and arm64 before moving their `latest` tags. The tags move sequentially. For a matched pair, wait for a successful workflow and run these commands in the corresponding Git checkout.

```sh
rev=$(git rev-parse HEAD)
export SCOUT_IMAGE=ghcr.io/kirin233x/kk-vidhub-scout:sha-$rev
export PROXY_IMAGE=ghcr.io/kirin233x/kk-vidhub-scout-proxy:sha-$rev
export KK_IMAGE_POLICY=never
docker compose pull --policy always web emby-proxy postgres pansou
docker compose up -d --no-build --pull never --wait
```

To pin exact builds, use both image references from the workflow summary in the form `image@sha256:…`. Save the resolved image names and `KK_IMAGE_POLICY=never` in the host's private `.env`. Back up the data before updating both images together.
