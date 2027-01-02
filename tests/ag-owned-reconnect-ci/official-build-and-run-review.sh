#!/bin/sh
# REVIEW ONLY. Dedicated disposable CI, no production credentials or commands.
set -eu
test "${AG_OWNED_RECONNECT_APPROVED_ONCE:-}" = 1
test "$(id -u)" -ne 0
here="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$here"
sha256sum -c SHA256SUMS_CI
missing=0
for bin in cc make bison flex perl pkg-config curl tar bzip2 sha256sum node npm; do
 if command -v "$bin" >/dev/null; then printf 'REQUIRED_TOOL %s=true\n' "$bin"; else printf 'REQUIRED_TOOL %s=false\n' "$bin"; missing=1; fi
done
test "$missing" -eq 0 || { echo 'HOLD missing required toolchain'; exit 1; }
root="$(mktemp -d "${RUNNER_TEMP:?}/ag-owned-reconnect-ci.XXXXXXXX")"
chmod 700 "$root"
export AG_PG_CI_ROOT="$root" AG_PG_PREFIX="$root/pg-prefix" AG_PG_RUNTIME_DIR="$here/fixture-driver"
export AG_LEGACY_RECONNECT_PG_TEST_ONLY=1 AG_LEGACY_RECONNECT_BROWSER_TEST_ONLY=1
cleanup() {
 rc=$?;trap - EXIT HUP INT TERM
 data="$root/fixture/cluster"
 if [ -f "$data/postmaster.pid" ]; then
  realdata="$(sed -n '2p' "$data/postmaster.pid")";actualport="$(sed -n '4p' "$data/postmaster.pid")";expectedport="$(cat "$root/fixture-pg-port" 2>/dev/null || true)"
  if [ "$realdata" = "$data" ] && [ -n "$expectedport" ] && [ "$expectedport" = "$actualport" ] && [ -x "$AG_PG_PREFIX/bin/pg_ctl" ]; then "$AG_PG_PREFIX/bin/pg_ctl" -D "$data" -w stop -m fast >/dev/null 2>&1 || rc=1; else rc=1; fi
 fi
 if [ -f "$data/postmaster.pid" ]; then echo 'HOLD exact disposable cluster not confirmed stopped';exit 1;fi
 if [ -f "$root/fixture-pg-pid" ]; then pid="$(cat "$root/fixture-pg-pid")";case "$pid" in ''|*[!0-9]*) rc=1;; *) if kill -0 "$pid" 2>/dev/null;then rc=1;else echo 'SUPERVISOR postmaster absent';fi;; esac;fi
 for marker in fixture-pg-port fixture-http-port; do
  if [ -f "$root/$marker" ]; then
   port="$(cat "$root/$marker")";node -e 'const n=Number(process.argv[1]);if(!Number.isInteger(n)||n<1||n>65535)process.exit(1);const s=require("node:net").connect(n,"127.0.0.1");s.setTimeout(2000);s.on("connect",()=>{s.destroy();process.exit(1)});s.on("error",e=>{if(e.code==="ECONNREFUSED")console.log("SUPERVISOR port closed");else process.exit(1)});s.on("timeout",()=>{s.destroy();process.exit(1)})' "$port" || rc=1
  fi
 done
 # If cleanup is uncertain retain this exact owned directory for the disposable runner's teardown.
 if [ "$rc" -eq 0 ]; then rm -rf -- "$root";test ! -e "$root" || rc=1;else echo 'HOLD result or cleanup; owned fixture retained until runner teardown';fi
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
# Same PG tarball/hash and reduced configure flags as earlier qualified official-source fixture.
pg_sha='9cf136a703d8ee2f83465c43be4e9e8e7930c82b0bfba13be7e2537be769ac55'
case "$pg_sha" in ''|*[!0-9a-f]*) echo 'HOLD invalid pinned SHA-256 characters';exit 1;; esac
test "${#pg_sha}" -eq 64 || { echo 'HOLD invalid pinned SHA-256 length';exit 1; }
curl --fail --silent --show-error --proto '=https' --tlsv1.2 --max-time 180 -o "$root/postgresql-17.12.tar.bz2" 'https://ftp.postgresql.org/pub/source/v17.12/postgresql-17.12.tar.bz2'
printf '%s  %s\n' "$pg_sha" "$root/postgresql-17.12.tar.bz2" | sha256sum -c -
tar -xjf "$root/postgresql-17.12.tar.bz2" -C "$root"
(cd "$root/postgresql-17.12" && ./configure --prefix="$AG_PG_PREFIX" --without-readline --without-zlib --without-icu && make -j2 && make install) > "$root/build.log" 2>&1 || { echo 'HOLD official source build failed';tail -20 "$root/build.log";exit 1; }
for bin in postgres initdb pg_ctl psql pg_config; do "$AG_PG_PREFIX/bin/$bin" --version; sha256sum "$AG_PG_PREFIX/bin/$bin";done
"$AG_PG_PREFIX/bin/pg_config" --configure
# Dependencies already installed in explicit CI steps from pinned lockfiles.
test -n "${AG_PLAYWRIGHT_ROOT:-}" && test -x "${AG_CHROMIUM_EXECUTABLE:-}"
node "$here/run_official_ci.mjs" > "$root/proof.log" 2>&1 || { cat "$root/proof.log";exit 1; }
cat "$root/proof.log"
test "$(grep -c '^PASS ' "$root/proof.log")" = 9
test "$(grep -c '^IDB PASS ' "$root/proof.log")" = 6
! grep -q '^HOLD' "$root/proof.log"
