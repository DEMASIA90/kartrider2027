#!/usr/bin/env bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then echo 'Install Node.js 20+ first.'; exit 1; fi
PORT="${PORT:-8787}" node server.mjs
