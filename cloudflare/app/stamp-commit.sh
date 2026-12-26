#!/bin/sh
# Writes which commit the online build is of, and whether the working tree was clean when it was made:
# two lines, "<commit>" and "clean" or "dirty". skills/put-trial-online/deploy-preview.sh reads them.
set -eu
cd "$(dirname "$0")/.."
{
  git rev-parse HEAD
  if [ -z "$(git status --porcelain)" ]; then echo clean; else echo dirty; fi
} > trial/built-app.commit
