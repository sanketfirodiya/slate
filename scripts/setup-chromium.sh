#!/usr/bin/env bash
# Prepares Playwright's Chromium on Debian or Ubuntu without root access.
#
#   eval "$(scripts/setup-chromium.sh)"
#
# System libraries and a font are unpacked into a directory of their own
# (CHROMIUM_LIBS_DIR, by default /tmp/slate-chromium); nothing is installed on
# the system. Progress goes to stderr. The only standard output is the export
# lines that let Chromium find those files.
#
# With root access, `npx playwright install --with-deps chromium` is simpler.
set -euo pipefail

dir="${CHROMIUM_LIBS_DIR:-/tmp/slate-chromium}"
packages=(
  libasound2 libatk-bridge2.0-0 libatk1.0-0 libatspi2.0-0 libdbus-1-3 libgbm1
  libglib2.0-0 libnspr4 libnss3 libx11-6 libxcb1 libxcomposite1 libxdamage1
  libxext6 libxfixes3 libxkbcommon0 libxrandr2 fonts-dejavu-core
)

log() { echo "setup-chromium: $*" >&2; }

for tool in apt-get dpkg-deb npx; do
  if ! command -v "$tool" >/dev/null; then
    log "needs $tool, which was not found"
    exit 1
  fi
done

cd "$(dirname "$0")/.."
log "installing Playwright's Chromium (the download can take several minutes)"
npx playwright install chromium-headless-shell >&2

if [[ ! -f $dir/.complete ]]; then
  log "unpacking system libraries into $dir"
  mkdir -p "$dir"/{state/lists/partial,cache/archives/partial,root}
  apt=(
    apt-get
    -o "Dir::State=$dir/state"
    -o "Dir::State::status=/var/lib/dpkg/status"
    -o "Dir::Cache=$dir/cache"
    -o "Debug::NoLocking=1"
  )
  "${apt[@]}" update >&2
  # Only packages the system lacks are downloaded.
  "${apt[@]}" install --yes --no-install-recommends --download-only \
    "${packages[@]}" >&2
  for package in "$dir"/cache/archives/*.deb; do
    [[ -e $package ]] || continue
    dpkg-deb --extract "$package" "$dir/root"
  done
  cat >"$dir/fonts.conf" <<XML
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>/usr/share/fonts</dir>
  <dir>$dir/root/usr/share/fonts</dir>
  <cachedir>$dir/font-cache</cachedir>
</fontconfig>
XML
  touch "$dir/.complete"
fi

libraries=$(find "$dir/root" -name '*.so*' -printf '%h\n' | sort -u | paste -sd:)
library_path="$libraries${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

browser=$(find "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" \
  -type f -name '*headless*shell' -perm -u+x | sort | tail -n 1)
if [[ -z $browser ]]; then
  log "Chromium was not found after installing it"
  exit 1
fi
if missing=$(LD_LIBRARY_PATH="$library_path" ldd "$browser" | grep 'not found'); then
  log "libraries are still missing:"
  echo "$missing" >&2
  exit 1
fi

log "ready"
printf 'export LD_LIBRARY_PATH=%q\n' "$library_path"
printf 'export FONTCONFIG_FILE=%q\n' "$dir/fonts.conf"
