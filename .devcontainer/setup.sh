#!/usr/bin/env bash
# CI and this container read the same Node version.
set -euo pipefail
source /usr/local/share/nvm/nvm.sh
nvm install "$(cat .devcontainer/.nvmrc)"
nvm alias default "$(cat .devcontainer/.nvmrc)"
npm ci --ignore-scripts
npx --no-install playwright install --with-deps chromium
