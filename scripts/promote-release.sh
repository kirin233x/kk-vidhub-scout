#!/usr/bin/env bash
# The default check is read-only. Only the main release job advances latest.
set -euo pipefail
mode=${1:---check}
[[ "$mode" == --check || "$mode" == --publish ]] || exit 2
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]] || exit 2
[[ "$WEB_DIGEST" =~ ^sha256:[0-9a-f]{64}$ && "$PROXY_DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 2
base="ghcr.io/$(printf '%s' "$GITHUB_REPOSITORY" | tr '[:upper:]' '[:lower:]')"
images=("$base" "$base-proxy")
digests=("$WEB_DIGEST" "$PROXY_DIGEST")

for i in 0 1; do
  image=${images[$i]}
  digest=${digests[$i]}
  echo "Checking $image@$digest"
  docker buildx imagetools inspect "$image:sha-$GITHUB_SHA" --format '{{json .Manifest}}' |
    jq -e --arg expected "$digest" '
      .digest == $expected and
      ([.manifests[] | select(.platform.os == "linux") | .platform.architecture]
        | index("amd64") != null and index("arm64") != null)' >/dev/null
  docker buildx imagetools inspect "$image@$digest" --format '{{json .Image}}' |
    jq -e --arg sha "$GITHUB_SHA" '
      .["linux/amd64"].config.Labels["org.opencontainers.image.revision"] == $sha and
      .["linux/arm64"].config.Labels["org.opencontainers.image.revision"] == $sha' >/dev/null
done

[[ "$mode" == --publish ]] || exit 0
[[ "$GITHUB_REF" == refs/heads/main ]] || exit 2
head_sha=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)
if [[ "$head_sha" != "$GITHUB_SHA" ]]; then
  echo "A newer main commit exists. Keeping the current latest tags."
  exit 0
fi
for i in 0 1; do
  image=${images[$i]}
  digest=${digests[$i]}
  docker buildx imagetools create --tag "$image:latest" "$image@$digest"
  [[ "$(docker buildx imagetools inspect "$image:latest" --format '{{.Manifest.Digest}}')" == "$digest" ]]
  echo "- \`$image@$digest\`" >> "$GITHUB_STEP_SUMMARY"
done
