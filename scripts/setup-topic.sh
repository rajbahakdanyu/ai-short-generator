#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
command -v llama-completion >/dev/null || brew install llama.cpp
mkdir -p .local-models
printf '%s\n' \
  'This setup downloads Gemma 3 under the Gemma Terms of Use:' \
  'https://ai.google.dev/gemma/terms' \
  'It also downloads SD-Turbo under the Stability AI Community License:' \
  'https://huggingface.co/stabilityai/sd-turbo/blob/b261bac6fd2cf515557d5d0707481eafa0485ec2/LICENSE.md'
read -r -p 'Type yes after reviewing both terms to continue: ' accepted
if [[ "$accepted" != "yes" ]]; then
  echo "Model setup cancelled; no model weights were downloaded." >&2
  exit 1
fi

verify() {
  local target=$1 algorithm=$2 expected=$3 actual
  if [[ "$algorithm" == "sha256" ]]; then
    actual=$(shasum -a 256 "$target" | awk '{print $1}')
  else
    actual=$(git hash-object -- "$target")
  fi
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
  local url=$1 target=$2 algorithm=$3 digest=$4
  ensure_safe_parent "$target"
  if [[ -L "$target" ]]; then
    echo "Model path $target is a symlink; it was left unchanged." >&2
    return 1
  fi
  if [[ -e "$target" ]]; then
    verify "$target" "$algorithm" "$digest"
    return
  fi
  mkdir -p "$(dirname "$target")"
  local partial="$target.partial"
  if [[ -L "$partial" ]]; then
    echo "Temporary model path $partial is a symlink; it was left unchanged." >&2
    return 1
  fi
  if ! curl --fail --location --retry 3 "$url" --output "$partial"; then
    rm -f -- "$partial"
    return 1
  fi
  if ! verify "$partial" "$algorithm" "$digest"; then
    rm -f -- "$partial"
    return 1
  fi
  mv "$partial" "$target"
}

fetch \
  https://huggingface.co/ggml-org/gemma-3-1b-it-GGUF/resolve/f9c28bcd85737ffc5aef028638d3341d49869c27/gemma-3-1b-it-Q4_K_M.gguf \
  .local-models/script.gguf sha256 8ccc5cd1f1b3602548715ae25a66ed73fd5dc68a210412eea643eb20eb75a135
base=https://huggingface.co/stabilityai/sd-turbo/resolve/b261bac6fd2cf515557d5d0707481eafa0485ec2
fetch "$base/model_index.json" .local-models/sd-turbo/model_index.json sha1 f74ca1646745f23bd748f47468afd60f73951da9
fetch "$base/scheduler/scheduler_config.json" .local-models/sd-turbo/scheduler/scheduler_config.json sha1 d1cbb1cb9d43687fd217cdbb65a03065b2855375
fetch "$base/text_encoder/config.json" .local-models/sd-turbo/text_encoder/config.json sha1 97ea68ede5facd8fc42ac4947694c9000016b83f
fetch "$base/text_encoder/model.fp16.safetensors" .local-models/sd-turbo/text_encoder/model.fp16.safetensors sha256 bc1827c465450322616f06dea41596eac7d493f4e95904dcb51f0fc745c4e13f
fetch "$base/tokenizer/merges.txt" .local-models/sd-turbo/tokenizer/merges.txt sha1 76e821f1b6f0a9709293c3b6b51ed90980b3166b
fetch "$base/tokenizer/special_tokens_map.json" .local-models/sd-turbo/tokenizer/special_tokens_map.json sha1 eaf8780e3c90b1af01a8574bf8596a9acebe6858
fetch "$base/tokenizer/tokenizer_config.json" .local-models/sd-turbo/tokenizer/tokenizer_config.json sha1 bd2abe19377557ff5771584921f9b65fa041fef0
fetch "$base/tokenizer/vocab.json" .local-models/sd-turbo/tokenizer/vocab.json sha1 469be27c5c010538f845f518c4f5e8574c78f7c8
fetch "$base/unet/config.json" .local-models/sd-turbo/unet/config.json sha1 de5b42a487ee4dddb17df5092e4c4a7b3da24a4e
fetch "$base/unet/diffusion_pytorch_model.fp16.safetensors" .local-models/sd-turbo/unet/diffusion_pytorch_model.fp16.safetensors sha256 40ec400881e27d1376c7c95c5bd495f407b33756e80eb6365e301c33a07af6e5
fetch "$base/vae/config.json" .local-models/sd-turbo/vae/config.json sha1 c4ee4e6c26ec43107d0684bf5ad1d6d60424f791
fetch "$base/vae/diffusion_pytorch_model.fp16.safetensors" .local-models/sd-turbo/vae/diffusion_pytorch_model.fp16.safetensors sha256 3e4c08995484ee61270175e9e7a072b66a6e4eeb5f0c266667fe1f45b90daf9a
if [[ -L .local-models/venv ]]; then
  echo "Local model environment path is a symlink; it was left unchanged." >&2
  exit 1
fi
python3.12 -m venv .local-models/venv
.local-models/venv/bin/python -m pip install 'diffusers==0.35.2' 'transformers==4.57.3' 'accelerate==1.16.0' 'torch==2.15.0' 'pillow==13.0.0' 'safetensors==0.8.0'
