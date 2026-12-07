#!/usr/bin/env bash
# Cross-build the two Windows executables and package their corresponding source.
# Ubuntu dependencies: gcc-mingw-w64-x86-64-posix, nasm, make, pkg-config, curl, xz-utils.
set -euo pipefail

output="$(realpath -m "${1:?Specify the FFmpeg artifact directory}")"
script="$(realpath "${BASH_SOURCE[0]}")"
target=x86_64-w64-mingw32
cross_prefix="${INTX_MINGW_PREFIX:-$target-}"
build_dir="$(mktemp -d)"
trap 'rm -rf "$build_dir"' EXIT

cd "$build_dir"
ffmpeg_source=ffmpeg-n8.1.2.tar.gz
x264_source=x264-0480cb0.tar.xz
curl --fail --location --retry 3 --silent --show-error \
  https://codeload.github.com/FFmpeg/FFmpeg/tar.gz/refs/tags/n8.1.2 -o "$ffmpeg_source"
curl --fail --location --retry 3 --silent --show-error \
  https://deb.debian.org/debian/pool/main/x/x264/x264_0.165.3223+git20250910.0480cb0.orig.tar.xz -o "$x264_source"
sha256sum --check <<SUMS
9fd092511605bbebafe095ea6d38d9e40f34d12f7386e1258372df8be0576eb7  $ffmpeg_source
de68ca43d0c6e09baeb86a38ed5cde86b0a84a21d6babcc569804201dc9df133  $x264_source
SUMS

mkdir ffmpeg x264
tar -xf "$ffmpeg_source" -C ffmpeg --strip-components=1
tar -xf "$x264_source" -C x264 --strip-components=1

cd x264
./configure --host="$target" --cross-prefix="$cross_prefix" --prefix="$build_dir/prefix" \
  --enable-static --disable-cli --disable-opencl
make -j"$(nproc)"
make install-lib-static

cd ../ffmpeg
PKG_CONFIG_LIBDIR="$build_dir/prefix/lib/pkgconfig" ./configure \
  --target-os=mingw32 --arch=x86_64 --enable-cross-compile --cross-prefix="$cross_prefix" \
  --disable-autodetect --disable-doc --disable-debug --disable-ffplay \
  --enable-gpl --enable-libx264 --pkg-config=pkg-config --pkg-config-flags=--static --extra-ldflags=-static
make -j"$(nproc)" ffmpeg.exe ffprobe.exe

mkdir -p "$output/bin" "$output/source"
cp ffmpeg.exe ffprobe.exe "$output/bin/"
cp COPYING.GPLv2 "$output/FFmpeg-LICENSE.txt"
cp ../x264/COPYING "$output/x264-LICENSE.txt"
cp "../$ffmpeg_source" "../$x264_source" "$script" "$output/source/"
