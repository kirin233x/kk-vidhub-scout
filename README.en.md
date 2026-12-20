# KK VidHub Scout

**Search in VidHub. If a title is missing, press Play to request it and follow its progress on your server’s home screen.**

KK VidHub Scout is a self-hosted fork of [Mediary Scout](https://github.com/fancydirty/mediary-scout) for households using VidHub and 115 cloud storage. It serves an Emby-compatible API from a computer or NAS. You can use it without a separate Emby Server, a mounted cloud drive or STRM files.

[中文指南](README.md) · [Quick start](#quick-start) · [Architecture](#architecture) · [Privacy](#privacy) · [Code map](#code-map) · [Build history](https://github.com/kirin233x/kk-vidhub-scout/actions/workflows/docker.yml)

## What this fork adds

Upstream provides AI-assisted selection, transfers, file verification, ongoing episode tracking and virtual Emby playback. These differences refer to [upstream commit 478fa18](https://github.com/fancydirty/mediary-scout/tree/478fa181820e6cd5719c5fc599db79c758accb69), the base of this fork.

| Task | Upstream at that revision | KK VidHub Scout |
| --- | --- | --- |
| Search from a player | Search the virtual Emby catalog | With an active 115 drive, the owner can also discover missing titles. Movie, TV and multi-search results are merged by type and TMDB ID. Add a year to narrow the results. |
| Request a missing title | Start acquisition in Scout and follow the task there | A stream request can start acquisition. Two separate progress libraries show movies and series alongside the existing library. |
| Find alternative sources | A custom PanSou service can fall back to a public service | Local 115 searches can query both in parallel. Additional web searches can find 115 shares and magnets. Duplicate candidates are filtered before selection. |
| Import existing files | Scout uses tracked titles and file records | Two dedicated upload folders support periodic discovery. A manual save page accepts links. |
| Deploy on a home LAN | Management and player routes share the web service | A separate player proxy limits LAN routes. Management binds to loopback by default. Completed setup rejects reconfiguration through the wizard. |

For a broader range of cloud providers or a desktop installer, check the [upstream project](https://github.com/fancydirty/mediary-scout). This fork focuses on the 115 workflow for the server owner.

## Quick start

You need Docker, a recent Compose plugin with `--wait` support, a 115 account and an API key for an OpenAI-compatible model. Third-party fees and storage quotas may apply. Use only content you are authorized to access.

### Published images

Wait for the [release workflow](https://github.com/kirin233x/kk-vidhub-scout/actions/workflows/docker.yml) to succeed for your revision. The public web and proxy images support Linux amd64 and arm64. Run these commands from a shell on macOS, Linux or WSL.

```sh
git clone https://github.com/kirin233x/kk-vidhub-scout.git
cd kk-vidhub-scout

rev=$(git rev-parse HEAD)
export SCOUT_IMAGE=ghcr.io/kirin233x/kk-vidhub-scout:sha-$rev
export PROXY_IMAGE=ghcr.io/kirin233x/kk-vidhub-scout-proxy:sha-$rev
export KK_IMAGE_POLICY=never
docker compose pull --policy always web emby-proxy postgres pansou
docker compose up -d --no-build --pull never --wait
docker compose ps
```

The exported variables last for the current shell. For persistent deployments save the resolved `SCOUT_IMAGE`, `PROXY_IMAGE` and `KK_IMAGE_POLICY=never` in your private `.env`. Use the two `image@sha256:…` references from the release summary to pin exact builds. The workflow checks both platform revisions and digests before moving the two `latest` tags sequentially.

**Source ZIP**   Extract the archive and run `docker compose up -d --wait` alongside `docker-compose.yml`. The build requires access to Docker Hub, GHCR and npm.

**Offline ZIP**   Keep `docker-compose.override.yml`, run `docker load -i images.tar` and then `docker compose up -d --no-build --pull never --wait`. Search, model calls, cloud transfers and playback still need internet access.

### Connect a player

1. On the host open [first-run setup](http://127.0.0.1:13015/setup). Set a player username, password and model credentials. The same password signs you into the portal.
2. Scan the QR code with the 115 app. Choose a login type that is unused on other devices. If you skip this step, connect the drive later in [Settings](http://127.0.0.1:13015/settings). Verify your model connection and cloud folders there.
3. Add an Emby server in VidHub or Infuse using HTTP, the host’s LAN address and port `13016`. Leave the path blank. Use the username and password from step 1 or the dedicated [player token](http://127.0.0.1:13015/settings#virtual-emby) as your password.
4. Refresh the server home screen. After linking 115, look for the two progress libraries. Test playback with a file you already have.

Once the owner and model have been saved, the wizard only handles the remaining 115 step. Finishing or skipping it closes setup. Existing installations with saved drive or model data are protected even if they predate admin passwords. Use Settings for later changes.

### NAS and network settings

From another computer you can forward the management port with `ssh -N -L 13015:127.0.0.1:13015 user@nas` and open [the local portal](http://127.0.0.1:13015/). Replace `user@nas` with your own SSH destination.

Copy [.env.example](.env.example) to `.env` if you need overrides. `WEB_BIND` defaults to `127.0.0.1:13015`. The player proxy listens on all IPv4 interfaces by default. Set `EMBY_BIND` to the desired interface, `EMBY_HOST` to the address shown in the wizard and `EMBY_PORT` to the player port. Restrict access to a trusted network. HTTP traffic is unencrypted.

## Architecture

```mermaid
flowchart TB
    browser["Admin browser"] -->|"Local 13015"| web
    player["VidHub / Infuse"] -->|"LAN 13016"| proxy
    subgraph host["Docker Compose"]
        proxy["emby-proxy<br/>Route filter"] -->|"Emby API"| web["web<br/>Portal · Emby · Worker"]
        web --> db[("postgres<br/>Library and settings")]
        web --> pan["pansou<br/>Local search"]
    end
    web -->|"Title and year"| tmdb["TMDB"]
    web -->|"Selection"| ext["Search and AI services"]
    web -->|"Save and verify"| drive["115 storage"]
    player -.->|"Direct playback"| drive
```

The four services in [Compose](docker-compose.yml) include the background worker inside `web`. PostgreSQL and PanSou have no published host ports by default.

- **Search**   Browsing titles and details does not start a transfer. A poster marked `待查找` means a title was found. The file may still be missing. Search pages are bounded by time and result limits.
- **Acquisition**   For a missing video, Play can queue a search, transfer or 115 offline download. Playback may time out before the task finishes. Refresh `获取进度 · 电影` or `获取进度 · 剧集`, or check the [activity page](http://127.0.0.1:13015/activity) for failures.
- **Playback**   After the target file is verified, reopen the title in `已入库`. When a 115 direct link is available, the player receives an HTTP 302 redirect and reads the video from cloud storage.
- **Manual imports**   Use [Save to 115](http://127.0.0.1:13015/save115) or put files in `影视库/电影` and `影视库/电视剧`. Include the year for remakes and episode numbers such as `S01E01` for series. Allow about ten minutes or [scan now](http://127.0.0.1:13015/?tab=library&manage=1).

## Privacy

Video files stay on your 115 drive. Automatic imports normally use `Mediary Scout/Movies`, `Mediary Scout/TV` and `Mediary Scout/Anime`. Removing a library entry and deleting a cloud file are separate actions. Check the listed files before deleting.

The PostgreSQL volume `pgdata` contains library records, credentials and progress. `mediary-data` holds application files and caches. Keep the volumes, backups, `.env`, player tokens and logs with download URLs private.

Depending on your settings, search terms and candidate details may reach TMDB, public PanSou, web search services, Internet Archive and the model provider. Setting `EMBY_PARALLEL_PANSOU=0` disables parallel lookup but still allows public fallback. `EMBY_AUTO115` and `EMBY_ARCHIVE_SEARCH` default to `1`. `EMBY_DETAIL115` and `EMBY_EXPANDED_SEARCH` default to `0`. Expanded searches can include titles classified as adult by TMDB.

### Verify the deployment

With the default bindings, run these read-only checks on the Docker host. Expect a healthy portal, an `ok` response from the player proxy and HTTP `403` for the management path on the player port. If you changed `EMBY_BIND`, use that address for the last two commands.

```sh
curl -fsS http://127.0.0.1:13015/api/health
curl -fsS http://127.0.0.1:13016/healthz
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:13016/settings
```

## Code map

| Area | Entry points |
| --- | --- |
| Player request path | [Proxy](emby-proxy/server.cjs) → [Next.js routing](apps/web/proxy.ts) → [Emby handler](apps/web/app/emby/%5B%5B...path%5D%5D/route.ts) |
| Library views and search | [Virtual Emby](packages/workflow/src/virtual-emby.ts) and [TMDB catalog](packages/workflow/src/tmdb-provider.ts) |
| Task execution | [Startup](apps/web/instrumentation.ts), [background worker](apps/web/lib/background-worker.ts) and [workflow worker](packages/workflow/src/worker.ts) |
| Source selection | [Runtime](apps/web/lib/workflow-runtime.ts), [PanSou](apps/web/lib/pansou-chain.ts) and [115 supplements](apps/web/lib/auto-save115.ts) |
| Storage and imports | [115 executor](packages/workflow/src/storage-115-executor.ts), [manual scan](apps/web/lib/manual-library.ts) and [library management](apps/web/lib/library-management.ts) |
| Persistence and first run | [Repository](packages/workflow/src/repository.ts), [PostgreSQL](packages/workflow/src/postgres.ts), [setup lifecycle](apps/web/lib/setup-state.ts) and [setup API](apps/web/app/api/setup/route.ts) |

Use Node.js 22.13+ in the full Git checkout. Use a dedicated database for integration tests. Source distribution archives omit the test suite.

```sh
npm ci --workspace apps/web --workspace packages/workflow --include-workspace-root
npm run build:workflow
npx --no-install tsc --project apps/web/tsconfig.json --noEmit
npm test -- --maxWorkers=3
```

## Updating and sharing

Back up both volumes and your private configuration before upgrading. Keep the original directory and Compose project name. Never use `docker compose down -v` unless you mean to delete the volumes.

For a registry install, run `git pull --ff-only` on a clean main branch, then repeat the [image commands](#published-images) starting at `rev=` and update your saved image references. For a source build, replace the source files, retain `.env` and run `docker compose up -d --build --wait`. For an offline install, load the new archive and its override file.

If an older root-owned volume prevents the web process from writing to `/app/data`, back up first and run `docker compose exec --user root web chown -Rh --from=0:0 node:node /app/data` once. New installations need no change.

From a full checkout, run `python3 scripts/package-docker.py` to generate a source ZIP from an [allowlist](https://github.com/kirin233x/kk-vidhub-scout/blob/main/scripts/package-docker.py). Share the generated archive and keep the configured instance private.

Based on [Mediary Scout](https://github.com/fancydirty/mediary-scout) with [PanSou](https://github.com/fish2018/pansou). See [LICENSE](LICENSE).
