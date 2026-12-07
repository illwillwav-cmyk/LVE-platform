#!/bin/sh
# A private local Supabase stack ("lane") per build, so parallel worktrees can run db tests and e2e at the same time
# instead of queueing on the one stack at 54321. Lane N uses ports 54321+N*100 etc. and app port 3000+N.
# Lane 0 is the normal stack (supabase/config.toml), untouched.
#
#   sh scripts/lane.sh 2 start          start lane 2 (slim: no studio, analytics or edge runtime)
#   sh scripts/lane.sh 2 dbtest         db reset --no-seed + pgTAP on lane 2
#   sh scripts/lane.sh 2 dbtypes        regenerate lib/database.types.ts from lane 2
#   sh scripts/lane.sh 2 e2e [specs…]   Playwright against lane 2 (its own app port)
#   sh scripts/lane.sh 2 run <cmd…>     any command with lane 2's env
#   sh scripts/lane.sh 2 stop           stop lane 2 (its data volume is kept; `stop --no-backup` is never used here)
#
# Keys come from `supabase status` of the lane into .lanes/N/env (git-ignored) and are never printed.
set -eu
cd "$(dirname "$0")/.."
N="${1:?lane number 1-9}"; CMD="${2:?start|stop|dbtest|dbtypes|e2e|run}"; shift 2
case "$N" in [1-9]) ;; *) echo "lane must be 1-9" >&2; exit 2 ;; esac
DIR=".lanes/$N"; W="$DIR"

make_lane() {
  # A copy, refreshed on every command (Supabase refuses paths that leave the lane's root, so no symlinks).
  mkdir -p "$DIR/supabase"
  find "$DIR/supabase" -maxdepth 1 -type l -delete
  rsync -a --delete --exclude config.toml --exclude .temp --exclude .branches supabase/ "$DIR/supabase/"
  python3 - "$N" <<'PY'
import re, sys
n = int(sys.argv[1]); off = n * 100
src = open('supabase/config.toml').read()
out, section = [], ''
for line in src.split('\n'):
    m = re.match(r'^\[([^\]]+)\]', line)
    if m: section = m.group(1)
    if re.match(r'^project_id\s*=', line):
        line = f'project_id = "lv-platform-lane{n}"'
    pm = re.match(r'^(\s*(?:port|shadow_port)\s*=\s*)(\d+)(.*)$', line)
    if pm and 54000 <= int(pm.group(2)) < 55000:
        line = f'{pm.group(1)}{int(pm.group(2)) + off}{pm.group(3)}'
    if section in ('studio', 'analytics', 'edge_runtime') and re.match(r'^enabled\s*=', line):
        line = 'enabled = false'
    out.append(line)
open(f'.lanes/{n}/supabase/config.toml', 'w').write('\n'.join(out))
PY
}

write_env() {
  npx supabase status --workdir "$W" -o env 2>/dev/null | python3 -c '
import sys, re
kv = dict(re.findall(r"^([A-Z_]+)=\"?([^\"\n]*)\"?$", sys.stdin.read(), re.M))
n = int(sys.argv[1])
url = kv.get("API_URL", "")
pub = kv.get("PUBLISHABLE_KEY") or kv.get("ANON_KEY", "")
sec = kv.get("SECRET_KEY") or kv.get("SERVICE_ROLE_KEY", "")
lines = [f"NEXT_PUBLIC_SUPABASE_URL={url}", f"LV_SUPABASE_URL={url}", f"SUPABASE_URL={url}",
         f"NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY={pub}", f"LV_SUPABASE_PUBLISHABLE_KEY={pub}",
         f"SUPABASE_SECRET_KEY={sec}", "SUPABASE_SERVICE_ROLE_KEY=" + kv.get("SERVICE_ROLE_KEY", sec),
         f"E2E_PORT={3000 + n}", f"NEXT_PUBLIC_SITE_URL=http://localhost:{3000 + n}", f"SUPABASE_DB_CONTAINER=supabase_db_lv-platform-lane{n}"]
open(f".lanes/{n}/env", "w").write("\n".join(lines) + "\n")
' "$N"
  [ -s "$DIR/env" ] || { echo "lane $N: could not read its status (is it started?)" >&2; exit 1; }
}

# SUPABASE_WORKDIR makes plain `supabase` calls (e2e/global-setup.ts runs `supabase db reset`) hit this lane, not 54322.
with_env() { set -a; . "./$DIR/env"; SUPABASE_WORKDIR="$DIR"; set +a; "$@"; }

case "$CMD" in
  start)   make_lane; npx supabase start --workdir "$W"; write_env; echo "lane $N up (app port $((3000 + N)))" ;;
  stop)    npx supabase stop --workdir "$W" ;;
  dbtest)  make_lane; [ -f "$DIR/env" ] || write_env; npx supabase db reset --no-seed --workdir "$W" && npx supabase test db --workdir "$W" ;;
  dbtypes) npx supabase gen types typescript --local --workdir "$W" > lib/database.types.ts ;;
  e2e)     make_lane; [ -f "$DIR/env" ] || write_env; with_env npx playwright test "$@" ;;
  run)     [ -f "$DIR/env" ] || write_env; with_env "$@" ;;
  *) echo "unknown command $CMD" >&2; exit 2 ;;
esac
