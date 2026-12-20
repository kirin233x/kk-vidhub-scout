# KK VidHub Scout

在自己的电脑或 NAS 上运行巡影，用 VidHub、Infuse 连接内置的 Emby 服务。搜索结果里既有已入库的影片，也有待获取的片目。待获取的影片需要经过资源匹配、115 转存或离线下载、目录核验，入库后才能播放。

[English guide](README.en.md) · [配置模板](.env.example) · [许可证](LICENSE)

## 首次安装

准备 Docker 和支持 `docker compose up --wait` 的新版 Compose V2 或更高版本、自己的 115 账号和 OpenAI 兼容模型的 API Key。模型调用和网盘服务可能产生费用。只在可信网络内运行，避免将端口直接暴露到互联网。

解压后进入包含 `docker-compose.yml` 的目录，在终端运行以下命令。默认从随包源码构建应用和播放代理，无需登录应用作者的镜像仓库。首次安装需要联网下载基础镜像、PanSou 和 npm 依赖。

```sh
docker compose up -d --wait
docker compose ps
```

如果包里带有 `images.tar` 和 `docker-compose.override.yml`，请先按包内的《离线安装》导入镜像。两种安装方式都需要互联网才能搜索、访问 115 和播放云端文件。

1. 打开本机 [首次配置](http://127.0.0.1:13015/setup)，设置 Emby 用户名、密码和自己的模型密钥。管理页使用相同密码，客户端也可使用设置页的独立播放令牌。
2. 打开 115 手机客户端扫码。选择其他设备没有在用的登录类型，以免原授权失效。若选择稍后连接，之后可从[设置](http://127.0.0.1:13015/settings)绑定网盘。连接 115 前，VidHub 只显示已有片库，无法在线找片或查看进度。向导检查已保存的授权状态和目录，完成后仍建议实际测试模型和网盘。
3. 在同一局域网的 VidHub 或 Infuse 选择添加 Emby 服务器。协议选 HTTP，地址填运行 Docker 的电脑或 NAS 的局域网 IP，端口默认 `13016`，路径留空。填写第一步设置的账号和密码。手机里的 `127.0.0.1` 指向手机自身。

首次向导只用于新安装。保存账号和模型后，只能继续连接或跳过 115。配置完成或跳过后，向导关闭。如需修改已有配置，请打开管理页的“设置”。旧版已有网盘或模型的实例即使未设管理密码，也会保留原配置。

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
| SCOUT_IMAGE / PROXY_IMAGE | 两张应用镜像的完整名称。确认两张镜像均已发布、可拉取后再配合 `KK_IMAGE_POLICY=always` 使用 |
| EMBY_EXPANDED_SEARCH / EMBY_DETAIL115 | 分享版默认关闭扩展片目和附加详情源。仅在需要时自行启用 |
| POSTGRES_PASSWORD | 初次创建数据库时指定。已有卷的密码不会因修改此变量自动更新 |

## 从 GitHub 镜像安装

巡影和播放代理的公开镜像支持 Linux 的 amd64 和 arm64。请等待 [发布流程](https://github.com/kirin233x/kk-vidhub-scout/actions/workflows/docker.yml) 全部成功。在已克隆的仓库根目录执行以下命令，两个镜像会使用同一个完整提交号。升级前先备份数据，在干净的 main 分支执行 `git pull --ff-only`，再执行同一组命令。

```sh
rev=$(git rev-parse HEAD)
export SCOUT_IMAGE=ghcr.io/kirin233x/kk-vidhub-scout:sha-$rev
export PROXY_IMAGE=ghcr.io/kirin233x/kk-vidhub-scout-proxy:sha-$rev
export KK_IMAGE_POLICY=never
docker compose pull --policy always web emby-proxy postgres pansou
docker compose up -d --no-build --pull never --wait
```

发布流程会核对两张镜像的摘要和两个架构的版本号，再更新两个 `latest` 标签。两个标签会依次更新。需要精确锁定版本时，可将发布摘要中的两个 `镜像名@sha256:…` 分别作为 `SCOUT_IMAGE` 和 `PROXY_IMAGE`。长期使用镜像安装时，请将两个镜像名及 `KK_IMAGE_POLICY=never` 保存在本机 `.env` 中。升级时同时修改两个标签，保留原项目名和数据卷。登录凭据、数据库和本地媒体配置只保存在使用者自己的服务器上。

## 日常使用

- **找片**　在 VidHub 搜片名。打开未入库条目并尝试播放会发起获取。返回服务器首页刷新「获取进度 · 电影」或「获取进度 · 剧集」。[巡影活动页](http://127.0.0.1:13015/activity) 可查看检索与失败信息。元数据命中不保证片源可用，离线任务耗时取决于 115 和资源状态。
- **已入库**　刷新「已入库 · 电影」或「已入库 · 剧集」。默认自动目录为 `Mediary Scout/Movies`、`Mediary Scout/TV` 和 `Mediary Scout/Anime`。
- **自己上传**　放入同一个 115 账号的 `影视库/电影` 或 `影视库/电视剧`，建议用「片名 (年份)」和季集号命名。在巡影媒体库中管理资源并触发扫描，或等待后台扫描。也可以在媒体库打开 [手动转存页](http://127.0.0.1:13015/save115)。
- **排查**　管理页能打开但播放器连不上时，核对协议、端口、局域网地址和防火墙。授权失效时在 [设置](http://127.0.0.1:13015/settings) 重新绑定原 115 账号。搜索请求可能发往 TMDB、公共 PanSou、网页搜索、Archive.org 及配置的模型和其他检索源。请只使用有权访问的资源。

## 数据、更新与分享

只启动 `web`、`emby-proxy`、`postgres` 和 `pansou` 四个服务。数据库与 PanSou 默认不发布到宿主机。Docker 启动后容器按 `unless-stopped` 恢复运行，桌面平台请开启 Docker 自身的登录启动。主动停止或移除的容器需重新启动。

```sh
docker compose logs --tail=100 web emby-proxy
docker compose stop
docker compose start
```

数据库和应用数据位于 `pgdata`、`mediary-data` 命名卷，包含个人凭据。升级前备份两个卷和本地配置，保留原目录名与 Compose 项目名。源码升级时以新包替换旧源码，保留自己的 `.env`，再执行 `docker compose up -d --build --wait`。镜像包升级按新包内的离线说明操作。避免使用 `docker compose down -v`，它会删除数据卷。

### 从旧的 root 镜像迁移

新装包默认以普通用户写入应用数据。只有沿用旧版命名卷且出现 `/app/data` 写入失败时，才需要在备份后执行以下一次性修复。命令只改变应用卷里原本属于 root 的文件，不操作 PostgreSQL 或云盘。自定义了宿主机目录映射时请先确认挂载路径。

```sh
docker compose exec --user root web chown -Rh --from=0:0 node:node /app/data
```

### 分发

从开发仓库生成源码分享包可运行 `python3 scripts/package-docker.py`。只分发新生成的压缩包。不要发送运行目录、`.env`、数据库、备份、日志、播放令牌或个人 Cookie。镜像包也无需包含任何已配置的账号数据。

基于 [Mediary Scout](https://github.com/fancydirty/mediary-scout)，搭配独立的 [PanSou](https://github.com/fish2018/pansou) 服务。各依赖及镜像保留原有许可。
