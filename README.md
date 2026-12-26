# KK VidHub Scout

> 自托管的家庭影音服务：在 NAS 或电脑上提供 Emby 兼容接口，VidHub 直接连上就能浏览片库；片库里还没有的影片，在播放器里就能发起获取，并在首页跟踪进度。

![Docker](https://img.shields.io/badge/Docker-Compose-2496ED) ![linux/amd64 | arm64](https://img.shields.io/badge/linux-amd64%20%7C%20arm64-555) ![TypeScript](https://img.shields.io/badge/TypeScript-npm%20workspaces-3178C6) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-state-336791) ![License 0BSD](https://img.shields.io/badge/license-0BSD-lightgrey)

**在 VidHub 里搜片。片库里还没有？点播放开始找资源，回到服务器首页即可查看进度。**

KK VidHub Scout 是 [巡影 Mediary Scout](https://github.com/fancydirty/mediary-scout) 面向 **VidHub + 115 网盘** 的自托管分支。它运行在你的电脑或 NAS 上，向播放器提供 Emby 兼容接口。无需另装 Emby Server、挂载网盘或生成 STRM 文件。

> **致谢**：本项目基于 [fancydirty/mediary-scout](https://github.com/fancydirty/mediary-scout)（0BSD 许可证）改造，保留原项目的许可证和版权声明，与原版的具体区别见[与原版的区别](#与原版的区别)。

[English](README.en.md) · [快速开始](#快速开始) · [与原版的区别](#与原版的区别) · [项目架构](#项目架构) · [数据与隐私](#数据与隐私) · [代码导航](#代码导航) · [构建记录](https://github.com/kirin233x/kk-vidhub-scout/actions/workflows/docker.yml)

<!-- 截图占位：放一张 VidHub 里「获取进度」片库和管理页的截图到 docs/ 后取消下面两行注释 -->
<!-- ![VidHub 中的获取进度](docs/player.png) -->
<!-- ![管理页](docs/admin.png) -->

## 技术亮点

- **不装 Emby 也能接入播放器**：提供 Emby 兼容接口（继承自原项目的虚拟 Emby），VidHub 等客户端直接把它当作 Emby 服务器使用，不用挂载网盘或生成 STRM 文件。
- **播放器里的完整闭环**：搜索合并已有片库和 TMDB 结果，按类型和 TMDB ID 去重；播放缺片时提交后台任务，电影和剧集各有一个「获取进度」片库，入库前会核对网盘里的实际文件。
- **局域网安全分层**：播放器走独立的 `emby-proxy`，只放行允许的 Emby 路由；管理页默认只绑定 `127.0.0.1`；首次向导完成后自动关闭，拒绝重复配置。
- **发布流程**：GitHub Actions 构建 amd64 和 arm64 双架构镜像，两个镜像都验证通过后才一起发布；也提供单文件 Compose 安装和离线包。

## 使用须知

本项目只用于管理你有权访问的内容。请遵守所在地的法律法规和各服务的使用条款，第三方服务（网盘、模型 API 等）可能产生费用或有配额限制。

## 从搜到片名到真正能播

项目的目标是让家人平时只用播放器。管理员负责首次配置，遇到授权失效、选错版本或找不到资源时，再打开巡影处理。

比如你在 VidHub 搜索「交锋」。进入「影视服务器」，点服务器旁的「查看全部」，可以分别查看电影和电视剧。想找特定版本时，试试 `骇客交锋 (2015)`。**只搜索和浏览详情不会发起转存。**

| 你看到了什么 | 巡影在做什么 | 下一步 |
| --- | --- | --- |
| 电影卡片上写着「待查找」 | 找到了片名、年份和海报，尚无可播放文件 | 核对版本后点播放，发起获取 |
| 播放器在等待，或提示播放失败 | 巡影可能仍在找资源、尝试转存或等待 115 离线下载 | 返回服务器首页刷新「获取进度 · 电影」或「获取进度 · 剧集」 |
| 「已入库」 | 巡影已在网盘中核验到文件 | 从「已入库」片库打开。如果上次播放已超时，再点一次播放 |
| 「暂无片源」或「获取失败」 | 这次没有得到可用文件 | 到[获取进度](http://127.0.0.1:13015/activity)看检索记录和失败原因，或[手动转存](http://127.0.0.1:13015/save115) |

**已有文件也能直接加入片库。** 把视频放进同一个 115 账号的下列目录。默认约每 10 分钟扫描一次，也可在[资源管理](http://127.0.0.1:13015/?tab=library&manage=1)立即扫描。识别成功后刷新 VidHub。重名影片请带年份，剧集请带季集号。

```text
影视库/
├── 电影/骇客交锋 (2015).mkv
└── 电视剧/剧名 (2024)/Season 01/S01E01.mkv
```

## 与原版的区别

原版已经提供 AI 选源、网盘转存、落盘核验、追更和虚拟 Emby。本分支把**发现缺片、请求获取、跟踪结果**接进播放器，重点维护 115 的使用体验。下表以[本分支采用的上游版本 `478fa18`](https://github.com/fancydirty/mediary-scout/tree/478fa181820e6cd5719c5fc599db79c758accb69)为比较基准。

| 场景 | 原版巡影 | KK VidHub Scout |
| --- | --- | --- |
| 在播放器里搜一部还没有的片 | 虚拟 Emby 搜索已有目录，另在巡影发起找片 | 站主连接 115 后，合并已有片库与 TMDB 电影、剧集、综合搜索结果，支持按年份筛选 |
| 等待新片入库 | 在巡影查看获取任务，播放器浏览片库 | 播放缺片时提交任务，播放器多出电影和剧集两个进度库，搜索候选与已入库内容分开展示 |
| 一个搜索源没找到资源 | 自建 PanSou 配合公共源回退 | 本地 115 搜索默认并行查询本地和公共 PanSou，可补搜 115 分享与磁力链接，按分享标识或磁力哈希去重 |
| 手里已有视频 | 虚拟 Emby 根据巡影的追踪和文件记录组织片库 | 增加两个手动上传目录的定时识别，也可直接提交分享链接或磁力链接 |
| 家庭局域网部署 | 默认通过 Web 服务端口提供管理页与虚拟 Emby | 播放器使用独立代理端口，管理页默认只在宿主机开放。首次向导完成后关闭，后续从设置页修改 |

如果你更看重多网盘管理或桌面安装，建议同时看看[原版文档](https://github.com/fancydirty/mediary-scout)。本分支的在线搜片和按需获取以站主账号、已连接的 115 和支持 Emby 的播放器为前提。片源可用性、网盘额度和客户端对视频格式的支持都会影响播放。

## 快速开始

准备好 Docker（含 Compose 2.24 或更高版本）、115 账号和兼容 OpenAI 的模型 API Key。支持 Intel、AMD 和 Apple 芯片的电脑及 ARM64 NAS。模型调用和网盘服务可能产生费用，请仅访问有权使用的资源。

### 从 GitHub 镜像安装

1. **下载** [compose.yaml](https://raw.githubusercontent.com/kirin233x/kk-vidhub-scout/main/deploy/compose.yaml) 到一个新建的 `kk-vidhub-scout` 文件夹。若浏览器直接显示内容，右键链接选择「链接另存为」，保留文件名。
2. **启动** Docker，在这个文件夹打开终端，运行下面这一行。首次启动会自动下载镜像。

   ```sh
   docker compose up -d --wait
   ```

3. **打开[巡影配置向导](http://127.0.0.1:13015/setup)**。如果装在 NAS 上，先按 [NAS 说明](#部署到-nas)连接管理页。

<details>
<summary>已有安装、离线包或源码包怎么用？</summary>

- **已安装**　进入[设置](http://127.0.0.1:13015/settings)修改配置。升级请保留原目录和数据卷，参见[更新说明](#数据更新与分享)。
- **离线包**　按包内《离线安装》操作，保留 `docker-compose.override.yml`。搜索、转存和播放仍需联网。
- **源码包**　在含 `docker-compose.yml` 的目录执行 `docker compose up -d --wait`，首次启动会联网编译。

</details>

### 连接 VidHub

1. 在向导里创建播放账号并填写模型配置。管理页使用同一个密码。
2. 用 115 手机客户端扫码。选择其他设备没有在用的登录类型，以免原授权失效。也可以稍后在[设置](http://127.0.0.1:13015/settings)绑定。建议在设置中测试模型连接并核对网盘目录。
3. 在同一局域网的 VidHub 添加 Emby 服务器。选 HTTP，填写电脑或 NAS 的局域网 IP 和端口 `13016`，路径留空。例如宿主机是 `192.168.1.20`，就填 `http://192.168.1.20:13016`。使用第一步的用户名和密码，或把[虚拟 Emby 设置](http://127.0.0.1:13015/settings#virtual-emby)里的专用访问令牌作为密码。
4. 刷新服务器首页。连接 115 后，确认能看到「已入库」和「获取进度」，再搜一部熟悉的片子核对类型和年份。验证播放时，优先用自己已经入库的文件。

`/setup` 只用于首次安装。账号和模型保存后，向导仅允许继续连接或跳过 115。完成或跳过后，旧表单和 `/api/setup` 都无法再次写入配置。已有网盘或模型的旧实例即使没有管理员密码，也不会被识别成新安装。

## 项目架构

默认 [Compose](docker-compose.yml) 启动四个服务。`web` 同时运行管理页面、虚拟 Emby 和后台任务。`emby-proxy` 只转发允许的 Emby 路由，`postgres` 保存业务状态，`pansou` 负责本地资源检索。无需额外部署 AI 聊天机器人或独立的任务进程。

```text
管理浏览器 ── 本机 13015 ──────────────────┐
VidHub ──── 局域网 13016 ── emby-proxy ───┤
                                         ▼
                                        web ── postgres  片库、进度和设置
                                         ├── TMDB       片名、年份和海报
                                         ├── pansou     本地检索
                                         ├── 外部搜索与模型  补充候选、选源
                                         └── 115 网盘   转存和文件核验

直链播放时    VidHub ────────────────────────▶ 115 网盘
```

**搜索阶段**　播放器查询先读已有片库。符合条件的站主搜索会并行查询 TMDB 的综合、电影、剧集接口，按类型和 TMDB ID 去重，再按片名匹配程度排序。带年份时会按年份筛选。分页有时间和数量限制，某个接口超时仍可使用其他接口的结果。

**获取阶段**　播放器请求缺片的视频流时，巡影提交后台任务。资源搜索会合并候选，结合标题、类型和文件信息筛选，再尝试 115 分享转存或磁力离线下载。任务会核对目标目录中的实际文件。默认自动目录在 `Mediary Scout/Movies`、`Mediary Scout/TV` 和 `Mediary Scout/Anime` 下。

**播放阶段**　已有文件直接走播放流程。服务端会在本次播放请求中等待约一分钟，期间每两秒检查一次文件。客户端可能更早超时。等待结束后，后台任务仍可能继续。拿到 115 直链时，服务通过 HTTP 302 把播放器引向网盘，视频由播放器直接读取。

## 数据与隐私

| 数据 | 保存位置或接收方 | 你可以控制什么 |
| --- | --- | --- |
| 账号、模型配置、115 授权、任务与播放进度 | 本机 PostgreSQL 卷 `pgdata`。应用缓存和其他运行文件在 `mediary-data` | 保护数据库、`.env` 和备份。不要把运行目录打包给别人 |
| 视频文件 | 你授权的 115 网盘 | 在[资源管理](http://127.0.0.1:13015/?tab=library&manage=1)区分「移出媒体库」与删除网盘文件。删除前核对文件清单 |
| 搜索词、片名与候选信息 | 可能发送至 TMDB、公共 PanSou、网页搜索、Internet Archive 及配置的模型服务 | 在设置与 `.env` 中选择服务。关闭 PanSou 并行查询后，公共源仍可能作为备用源 |
| 播放凭据与直链 | 播放器、巡影和提供视频的网盘服务 | 不要公开访问令牌或含下载地址的日志。重置令牌后，使用旧令牌的客户端需重新填写 |

默认播放端口会监听所有 IPv4 网卡。HTTP 流量没有传输加密，请用防火墙或 `EMBY_BIND` 限制访问范围。管理页默认绑定 `127.0.0.1`。PostgreSQL 和 PanSou 默认不发布宿主机端口。

### 自己验证部署

在 Docker 宿主机上按默认端口执行以下只读检查。正常情况下，管理服务返回包含 `ok` 的健康状态，播放器代理返回 `ok`，最后一次请求返回 `403`。最后一条用于验证播放器端口会拒绝管理路由。

```sh
curl -fsS http://127.0.0.1:13015/api/health
curl -fsS http://127.0.0.1:13016/healthz
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:13016/settings
```

如果修改了 `EMBY_BIND`，请把后两条命令的地址换成实际绑定的 IP。管理页正常、手机却连不上时，先核对手机使用的是宿主机地址和播放端口，再检查防火墙。

## 代码导航

项目使用 TypeScript 和 npm workspaces。`apps/web` 负责页面、HTTP 接口与各项服务的连接，`packages/workflow` 负责媒体检索、任务执行、网盘操作和数据存储。想跟踪一次播放请求，可以按下面的顺序读代码。

| 想了解的问题 | 从这里开始 |
| --- | --- |
| 播放器请求怎么进入服务 | [代理路由白名单](emby-proxy/server.cjs) → [Next.js 请求分发](apps/web/proxy.ts) → [Emby 路由](apps/web/app/emby/%5B%5B...path%5D%5D/route.ts) |
| 搜索结果与进度库怎么生成 | [虚拟 Emby](packages/workflow/src/virtual-emby.ts) 中的 `withDiscovery` 和 `progressFolders`，以及 [TMDB 搜索](packages/workflow/src/tmdb-provider.ts) 中的 `searchCatalog` |
| 谁执行后台任务 | [服务启动](apps/web/instrumentation.ts) → [后台任务轮询](apps/web/lib/background-worker.ts) → [工作流执行器](packages/workflow/src/worker.ts) |
| 如何增加搜索源或修改筛选 | [服务组装](apps/web/lib/workflow-runtime.ts)、[PanSou 选择与回退](apps/web/lib/pansou-chain.ts)、[115 补搜与去重](apps/web/lib/auto-save115.ts) |
| 如何转存并核对文件 | [115 执行器](packages/workflow/src/storage-115-executor.ts)、[手动上传识别](apps/web/lib/manual-library.ts)、[资源管理](apps/web/lib/library-management.ts) |
| 如何保存状态和防止重复初始化 | [存储接口](packages/workflow/src/repository.ts)、[PostgreSQL 实现](packages/workflow/src/postgres.ts)、[首次安装判断](apps/web/lib/setup-state.ts)、[写入接口](apps/web/app/api/setup/route.ts) |

从完整 Git 仓库运行检查需要 Node.js 22.13 或更高版本。请在独立开发环境运行，数据库集成测试只连接专用测试库。分享用的源码压缩包不包含完整测试集。

```sh
npm ci --workspace apps/web --workspace packages/workflow --include-workspace-root
npm run build:workflow
npx --no-install tsc --project apps/web/tsconfig.json --noEmit
npm test -- --maxWorkers=3
```

## 部署到 NAS

默认只有宿主机可以访问管理页。可从自己的电脑转发端口，再访问电脑上的 [管理页](http://127.0.0.1:13015/)。把命令中的用户名和地址替换为 NAS 实际值。

```sh
ssh -N -L 13015:127.0.0.1:13015 user@192.168.1.20
```

也可在可信网络内将 `.env.example` 复制为 `.env`，只绑定 NAS 实际拥有的内网地址。开放管理页前请先在本机或通过 SSH 完成首次配置。HTTP 为明文传输。更改配置后重新执行启动命令。

```dotenv
WEB_BIND=192.168.1.20:13015
EMBY_BIND=192.168.1.20
EMBY_HOST=192.168.1.20
EMBY_PORT=13016
```

| 配置 | 默认值或用途 |
| --- | --- |
| WEB_BIND | `127.0.0.1:13015`，仅本机管理。端口占用时可改为其他端口 |
| EMBY_BIND | `0.0.0.0`，播放代理监听全部 IPv4 网卡，建议配合防火墙限制访问。只在本机使用可改为 `127.0.0.1` |
| EMBY_HOST / EMBY_PORT | 向导显示的地址和实际发布的端口。HOST 只填 IP 或主机名 |
| DOCKER_MIRROR / NPM_REGISTRY | 可选的可信 Docker Hub 镜像前缀和 npm 源 |
| PANSOU_IMAGE | 默认 `ghcr.io/fish2018/pansou-web:latest`，与 Docker Hub 的加速设置独立 |
| SCOUT_IMAGE / PROXY_IMAGE | 两张应用镜像的完整名称。固定版本时与 `KK_IMAGE_POLICY=never` 一起保存，升级前先拉取新镜像 |
| EMBY_EXPANDED_SEARCH | 默认 `0`。设为 `1` 后，站主的电影和剧集搜索可包含 TMDB 成人分类 |
| EMBY_PARALLEL_PANSOU | 默认 `1`。本地 115 检索时并行查询公共 PanSou。设为 `0` 后改为按需回退 |
| EMBY_AUTO115 / EMBY_DETAIL115 | 默认分别为 `1` 和 `0`。前者控制网页补搜，后者控制附加详情源 |
| EMBY_ARCHIVE_SEARCH | 默认 `1`。允许磁力候选时可检索 Internet Archive，设为 `0` 关闭 |
| POSTGRES_PASSWORD | 初次创建数据库时指定。已有卷的密码不会因修改此变量自动更新 |

## 数据、更新与分享

数据库与 PanSou 默认不发布到宿主机。Docker 启动后容器按 `unless-stopped` 恢复运行，桌面平台请开启 Docker 自身的登录启动。主动停止或移除的容器需重新启动。

```sh
docker compose logs --tail=100 web emby-proxy
docker compose stop
docker compose start
```

[发布流程](https://github.com/kirin233x/kk-vidhub-scout/blob/main/.github/workflows/docker.yml)先运行测试，再构建 Web 和代理镜像。[发布脚本](https://github.com/kirin233x/kk-vidhub-scout/blob/main/scripts/promote-release.sh)核对两种架构的版本号和镜像摘要，再依次更新 `latest`。标准 Compose 部署不会自行切换版本。单文件安装请先备份，然后在原目录执行 `docker compose pull && docker compose up -d --pull never --wait`。若要固定版本，可在同目录的 `.env` 里把 `SCOUT_IMAGE` 和 `PROXY_IMAGE` 设为同次发布的完整镜像地址（含摘要）。旧版 Git 安装继续使用原 Compose 文件和项目名，更新这两个地址后再拉取并启动。

升级前备份 `pgdata`、`mediary-data` 和本地配置，保留原目录名与 Compose 项目名。源码升级时以新包替换旧源码，保留自己的 `.env`，再执行 `docker compose up -d --build --wait`。镜像包升级按新包内的离线说明操作。避免使用 `docker compose down -v`，它会删除数据卷。

### 从旧的 root 镜像迁移

新装包默认以普通用户写入应用数据。只有沿用旧版命名卷且出现 `/app/data` 写入失败时，才需要在备份后执行以下一次性修复。命令只改变应用卷里原本属于 root 的文件，不操作 PostgreSQL 或云盘。自定义了宿主机目录映射时请先确认挂载路径。

```sh
docker compose exec --user root web chown -Rh --from=0:0 node:node /app/data
```

### 分发

从完整开发仓库运行 `python3 scripts/package-docker.py`，会按[文件白名单](https://github.com/kirin233x/kk-vidhub-scout/blob/main/scripts/package-docker.py)生成 `outputs/KK-VidHub-Scout-Docker.zip`。只分发新生成的压缩包。不要发送运行目录、`.env`、数据库、备份、日志、播放令牌或个人 Cookie。镜像包也无需包含任何已配置的账号数据。

基于 [Mediary Scout](https://github.com/fancydirty/mediary-scout)，搭配独立的 [PanSou](https://github.com/fish2018/pansou) 服务。各依赖及镜像保留原有许可。
