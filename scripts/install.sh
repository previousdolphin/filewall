#!/bin/sh
# Installs FileWall on a Mac or on Linux. Read it first if you like: it downloads one file, checks it, and puts it in place.
#   curl -fsSL https://filewall.placeright.now/install.sh | sh
set -eu

version="0.2.1"
from="${FILEWALL_FROM:-https://github.com/filewall-app/filewall/releases/download/v$version}"

# Everything is one function, so that a download that breaks off in the middle does nothing at all.
main() {
say() { printf '%s\n' "$*"; }
stop() { printf '%s\n' "$*" >&2; exit 1; }

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) file="FileWall-$version-mac-apple-silicon.zip" ;;
  Darwin-x86_64)
    # A Terminal that runs under Rosetta says Intel on a Mac with Apple silicon.
    if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then file="FileWall-$version-mac-apple-silicon.zip"; else file="FileWall-$version-mac-intel.zip"; fi ;;
  Linux-x86_64) file="FileWall-$version-linux.tar.gz" ;;
  *) stop "There is no ready-made FileWall for this computer yet. You can build it from the source." ;;
esac
if [ "$(uname -s)" = Darwin ] && [ "$(sw_vers -productVersion | cut -d. -f1)" -lt 13 ]; then stop "FileWall needs macOS 13 or newer."; fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

say "Downloading $file"
curl -fL --progress-bar -o "$work/$file" "$from/$file"
curl -fsSL -o "$work/sums" "$from/SHA256SUMS.txt"

# The file must be exactly the one that was released.
want="$(awk -v f="$file" '$2 == f { print $1 }' "$work/sums")"
if command -v shasum >/dev/null 2>&1; then have="$(shasum -a 256 "$work/$file" | cut -d' ' -f1)"; else have="$(sha256sum "$work/$file" | cut -d' ' -f1)"; fi
[ -n "$want" ] && [ "$want" = "$have" ] || stop "The download isn't the file that was released, so nothing was installed. Please try again."

if [ "$(uname -s)" = Darwin ]; then
  to="/Applications"; [ -w "$to" ] || { to="$HOME/Applications"; mkdir -p "$to"; }
  to="${FILEWALL_TO:-$to}"
  ditto -x -k "$work/$file" "$work/new"
  codesign --verify --deep --strict "$work/new/FileWall.app" || stop "The app is damaged, so nothing was installed."
  if pgrep -f "$to/FileWall.app/Contents/MacOS/FileWall" >/dev/null 2>&1; then stop "FileWall is open. Close it, then run this again."; fi
  # The old one stays until the new one is in place.
  [ ! -e "$to/FileWall.app" ] || mv "$to/FileWall.app" "$work/old.app"
  mv "$work/new/FileWall.app" "$to/FileWall.app" || { [ ! -e "$work/old.app" ] || mv "$work/old.app" "$to/FileWall.app"; stop "FileWall couldn't be put into $to."; }
  say "FileWall is in $to. Start it from there, or type: open \"$to/FileWall.app\""
else
  to="${FILEWALL_TO:-$HOME/.local/share}"; mkdir -p "$to" "$HOME/.local/bin"
  tar -xzf "$work/$file" -C "$work"
  [ ! -e "$to/FileWall" ] || mv "$to/FileWall" "$work/old"
  mv "$work/FileWall" "$to/FileWall"
  ln -sf "$to/FileWall/FileWall" "$HOME/.local/bin/filewall"
  say "FileWall is in $to/FileWall. Start it with: $HOME/.local/bin/filewall"
fi
}

main "$@"
