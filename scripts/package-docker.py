#!/usr/bin/env python3
"""Create a source-only Docker release from tracked paths in the working tree."""
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import stat
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TOP = "kk-vidhub-scout"
BASE = {
    "README.md", "README.en.md", "LICENSE", "Dockerfile", "docker-compose.yml",
    ".env.example", ".dockerignore", "package.json", "package-lock.json", "tsconfig.json",
    "scripts/reset-password.mjs", "deploy/pansou.channels.env", "emby-proxy/server.cjs",
    "emby-proxy/Dockerfile", "emby-proxy/.dockerignore", "apps/web/package.json",
    "apps/web/app/icon.svg", "apps/web/tsconfig.json", "packages/workflow/package.json", "packages/workflow/tsconfig.json",
}
REQUIRED = BASE | {
    "apps/web/app/setup/page.tsx", "apps/web/app/api/setup/route.ts",
    "apps/web/components/setup-portal.module.css", "apps/web/lib/setup-state.ts",
    "apps/web/proxy.ts", "apps/web/app/icon.svg", "packages/workflow/src/index.ts",
}
IGNORED = {"dist", "node_modules", "coverage", "test", "tests", "__tests__", "backups", "data"}


def included(name):
    path = PurePosixPath(name)
    if path.is_absolute() or ".." in path.parts or "\\" in name:
        return False
    if name in BASE:
        return True
    if any(p.startswith(".") or p in IGNORED for p in path.parts):
        return False
    if any(marker in path.name for marker in (".spec.", ".test.")):
        return False
    if name.startswith("apps/web/public/"):
        return path.suffix in {".svg", ".png", ".ico", ".woff2"}
    return name.startswith(("apps/web/", "packages/workflow/src/")) and path.suffix in {
        ".ts", ".tsx", ".css", ".mjs", ".js",
    }


def package(output):
    tracked = subprocess.check_output(["git", "ls-files", "--cached", "-z"], cwd=ROOT)
    names = sorted({n for n in tracked.decode("utf-8").split("\0") if n and included(n)})
    missing = REQUIRED.difference(names)
    if missing:
        raise SystemExit("Missing tracked release files: " + ", ".join(sorted(missing)))
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        artifact = Path(tmp) / "release.zip"
        with zipfile.ZipFile(artifact, "w") as archive:
            for name in names:
                source = ROOT / name
                if not source.is_file() or source.resolve() != source:
                    raise SystemExit("Not a regular repository file: " + name)
                entry = zipfile.ZipInfo(f"{TOP}/{name}")
                entry.create_system = 3
                entry.external_attr = (stat.S_IFREG | 0o644) << 16
                archive.writestr(entry, source.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(artifact) as archive:
            broken = archive.testzip()
            if broken:
                raise SystemExit("ZIP integrity failure: " + broken)
        artifact.replace(output)
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_name(output.name + ".sha256").write_text(f"{digest}  {output.name}\n", encoding="utf-8")
    print(f"{output.name}  {len(names)} files  {digest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "outputs")
    args = parser.parse_args()
    package(args.output_dir.resolve() / "KK-VidHub-Scout-Docker.zip")
