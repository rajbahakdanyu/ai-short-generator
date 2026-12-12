#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

printf '%s\n' \
  'This setup downloads Kokoro model weights licensed under Apache-2.0:' \
  'https://huggingface.co/hexgrad/Kokoro-82M'
read -r -p 'Type yes after reviewing the licence to continue: ' accepted
if [[ "$accepted" != "yes" ]]; then
  echo "Voice model setup cancelled; no model weights were downloaded." >&2
  exit 1
fi

verify() {
  local target=$1 expected=$2 actual
  actual=$(shasum -a 256 "$target" | awk '{print $1}')
  if [[ "$actual" != "$expected" ]]; then
    echo "Integrity check failed for $target; the file was left unchanged." >&2
    return 1
  fi
}

ensure_safe_parent() {
  local target=$1 current= component
  local -a components
  IFS=/ read -r -a components <<< "$(dirname "$target")"
  for component in "${components[@]}"; do
    current="${current:+$current/}$component"
    if [[ -L "$current" || ( -e "$current" && ! -d "$current" ) ]]; then
      echo "Unsafe model directory $current; no files were changed." >&2
      return 1
    fi
  done
}

fetch() {
  local url=$1 target=$2 digest=$3
  ensure_safe_parent "$target"
  if [[ -L "$target" ]]; then
    echo "Model path $target is a symlink; it was left unchanged." >&2
    return 1
  fi
  if [[ -e "$target" ]]; then
    verify "$target" "$digest"
    return
  fi
  local partial="$target.partial"
  if [[ -L "$partial" ]]; then
    echo "Temporary model path $partial is a symlink; it was left unchanged." >&2
    return 1
  fi
  if ! curl --fail --location --retry 2 "$url" --output "$partial"; then
    rm -f -- "$partial"
    return 1
  fi
  if ! verify "$partial" "$digest"; then
    rm -f -- "$partial"
    return 1
  fi
  mv "$partial" "$target"
}

ensure_safe_parent .kokoro/kokoro-v1.0.onnx
if [[ -L .kokoro/venv ]]; then
  echo "Kokoro environment path is a symlink; it was left unchanged." >&2
  exit 1
fi
mkdir -p .kokoro
if [[ ! -x .kokoro/venv/bin/python ]]; then
  python3.12 -m venv .kokoro/venv
fi
.kokoro/venv/bin/python -m pip install 'kokoro-onnx==0.6.1' 'soundfile==0.14.0'

release=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1
fetch "$release/kokoro-v1.0.onnx" .kokoro/kokoro-v1.0.onnx beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a
fetch "$release/voices-v1.0.bin" .kokoro/voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
