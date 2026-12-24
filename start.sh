#!/bin/sh
# Starts Guitar Rock Gods and opens the browser. Close it with Ctrl+C.
cd "$(dirname "$0")" || exit 1
if [ ! -x .venv/bin/python ]; then
  ./setup.sh || exit 1
fi
exec .venv/bin/python run.py "$@"
