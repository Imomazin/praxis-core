#!/usr/bin/env bash
# Start a disposable local PostgreSQL 16 for development and API tests.
#
#   npm run db:local            # start (idempotent)
#   npm run db:local -- stop    # stop
#
# Data lives in .data/pg (git-ignored). Prints the DATABASE_URL to use.
# Never point this script at a shared or production database.
set -euo pipefail

PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.data/pg"
PORT="${PRAXIS_LOCAL_PG_PORT:-54329}"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then
  # PostgreSQL refuses to run as root; use the system postgres account.
  RUN_AS=(runuser -u postgres --)
fi

if [ "${1:-start}" = "stop" ]; then
  "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$DATA" stop -m fast || true
  exit 0
fi

mkdir -p "$ROOT/.data"
if [ ! -f "$DATA/PG_VERSION" ]; then
  mkdir -p "$DATA"
  if [ "${#RUN_AS[@]}" -gt 0 ]; then chown -R postgres "$ROOT/.data"; fi
  "${RUN_AS[@]}" "$PG_BIN/initdb" -D "$DATA" -U praxis --auth=trust -E UTF8 >/dev/null
fi

if ! "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$DATA" -l "$DATA/server.log" -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" -w start >/dev/null
fi

for db in praxis praxis_test; do
  if ! "$PG_BIN/psql" -h 127.0.0.1 -p "$PORT" -U praxis -d postgres -tAc "select 1 from pg_database where datname='$db'" | grep -q 1; then
    "$PG_BIN/createdb" -h 127.0.0.1 -p "$PORT" -U praxis "$db"
  fi
done

echo "Local PostgreSQL running on port $PORT"
echo "DATABASE_URL=postgres://praxis@127.0.0.1:$PORT/praxis"
echo "TEST_DATABASE_URL=postgres://praxis@127.0.0.1:$PORT/praxis_test"
