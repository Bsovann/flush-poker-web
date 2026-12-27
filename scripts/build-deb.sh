#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
repo=$PWD
if [[ $(dpkg --print-architecture) != amd64 ]]; then
    echo 'Run this package build on Linux amd64.' >&2
    exit 2
fi

app_version=$(node -p 'require("./package.json").version')
commit=$(git rev-parse HEAD)
commit_time=$(git show -s --format=%ct "$commit")
version="$app_version+git$commit_time.${commit:0:12}-1"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
root=$stage/root
app=$root/usr/lib/flush-poker/app
bin=$root/usr/lib/flush-poker/bin
doc=$root/usr/share/doc/flush-poker-beta
output=$repo/dist/deb

install -d "$app" "$bin" "$doc" "$root/DEBIAN" "$root/usr/bin" "$root/usr/lib/systemd/system" "$output"
install -m 0644 -D -t "$app" package.json package-lock.json
for workspace in apps/server apps/web packages/poker packages/protocol; do
    install -m 0644 -D "$workspace/package.json" "$app/$workspace/package.json"
done
for workspace in apps/server apps/web; do
    cp -R "$workspace/dist" "$app/$workspace/"
done
install -m 0644 -D scripts/table-backup.ts "$app/scripts/table-backup.ts"
install -m 0644 PHASE-4.md "$doc/PHASE-4.md"
install -m 0644 -D ops/beta-alerts.yml "$doc/ops/beta-alerts.yml"
printf '%s\n' "$commit" > "$doc/commit"
npm ci --prefix "$app" --omit=dev --ignore-scripts --no-audit --no-fund

# Pin the official Linux amd64 runtimes independently of the runner's Node version.
cd "$stage"
node_archive=node-v24.22.3-linux-x64.tar.xz
caddy_archive=caddy_2.11.2_linux_amd64.tar.gz
curl --fail --silent --show-error --location --retry 3 \
    "https://nodejs.org/dist/v24.22.3/$node_archive" -o "$node_archive"
curl --fail --silent --show-error --location --retry 3 \
    "https://github.com/caddyserver/caddy/releases/download/v2.11.2/$caddy_archive" -o "$caddy_archive"
printf '%s  %s\n' '4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb' "$node_archive" | sha256sum --check
printf '%s  %s\n' '2513b289054386b76642a9e8bfc10d217df2b5361e4cdd0c72672b0eeab57ae737d57466eb70f1a44233cbcc697ecf21de88137ca45ef4b64f150a32b58f5f14' "$caddy_archive" | sha512sum --check
tar -xf "$node_archive" node-v24.22.3-linux-x64/bin/node node-v24.22.3-linux-x64/LICENSE
tar -xf "$caddy_archive" caddy LICENSE
install -m 0755 node-v24.22.3-linux-x64/bin/node caddy "$bin/"
install -m 0644 node-v24.22.3-linux-x64/LICENSE "$doc/LICENSE.node"
install -m 0644 LICENSE "$doc/LICENSE.caddy"

cd "$repo"
install -m 0755 -t "$root/DEBIAN" ops/deb/postinst ops/deb/prerm ops/deb/postrm
install -m 0755 ops/deb/flush-poker-configure "$root/usr/bin/flush-poker-configure"
install -m 0755 ops/deb/render-caddy "$bin/render-caddy"
install -m 0644 -t "$root/usr/lib/systemd/system" ops/deb/*.service
sed "s/@VERSION@/$version/" ops/deb/control > "$root/DEBIAN/control"
chmod -R a+rX,go-w "$root/usr"

filename="flush-poker-beta_${version}_amd64.deb"
dpkg-deb --root-owner-group -Zgzip -z6 --build "$root" "$output/$filename"
cd "$output"
sha256sum "$filename" > "$filename.sha256"
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
    printf 'commit=%s\npackage=%s\n' "$commit" "$output/$filename" >> "$GITHUB_OUTPUT"
fi
