#!/bin/sh
# REVIEW ONLY - do not execute before review + unique CI approval.
set -eu
test "${AG_E2E_APPROVED_ONCE:-}" = 1
test "$(id -u)" -ne 0
here="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$here"
sha256sum -c SHA256SUMS
# Fixed required tool inventory, no package install. Configure remains authoritative for headers/compilation.
missing=0
for bin in cc make bison flex perl pkg-config curl tar bzip2 sha256sum node npm; do
 if command -v "$bin" >/dev/null; then printf 'REQUIRED_TOOL %s=true\n' "$bin"; else printf 'REQUIRED_TOOL %s=false\n' "$bin"; missing=1; fi
done
if [ "$missing" -ne 0 ]; then echo 'HOLD missing required toolchain'; exit 1; fi
# Optional feature detection, informational only: pkg-config presence is not a complete header probe.
for dep in icu-uc icu-i18n readline zlib; do
 if pkg-config --exists "$dep"; then printf 'OPTIONAL_PKG_CONFIG %s=true\n' "$dep"; else printf 'OPTIONAL_PKG_CONFIG %s=false\n' "$dep"; fi
done
echo 'CONFIGURE_FLAGS --without-readline --without-zlib --without-icu'
root="$(mktemp -d "${RUNNER_TEMP:?}/ag-e2e-fixture.XXXXXXXX")"
export AG_E2E_ROOT="$root" AG_E2E_PREFIX="$root/pg-prefix"
chmod 700 "$root"
cleanup() {
 rc=$?
 trap - EXIT HUP INT TERM
 # Supervisor only knows this owned exact temp root and cluster. Do not affect any other instance.
 if [ -f "$root/fixture-cluster/postmaster.pid" ]; then
  if [ -x "$AG_E2E_PREFIX/bin/pg_ctl" ]; then
   "$AG_E2E_PREFIX/bin/pg_ctl" -D "$root/fixture-cluster" -w stop -m fast >/dev/null 2>&1 || rc=1
  else rc=1; fi
 fi
 if [ -f "$root/fixture-cluster/postmaster.pid" ]; then
  echo 'HOLD exact disposable cluster not confirmed stopped'; rc=1
 else
  if [ -f "$root/fixture-pg-pid" ]; then
   pid="$(cat "$root/fixture-pg-pid")"
   case "$pid" in ''|*[!0-9]*) rc=1 ;; *) if kill -0 "$pid" 2>/dev/null; then echo 'HOLD observed postmaster PID still exists'; rc=1; else echo 'SUPERVISOR postmaster absent'; fi ;; esac
  fi
  for marker in fixture-pg-port fixture-http-port; do
   if [ -f "$root/$marker" ]; then
    port="$(cat "$root/$marker")"
    node -e 'const n=Number(process.argv[1]);if(!Number.isInteger(n)||n<1||n>65535)process.exit(1);const s=require("node:net").connect(n,"127.0.0.1");s.setTimeout(2000);s.on("connect",()=>{s.destroy();process.exit(1)});s.on("error",e=>{if(e.code==="ECONNREFUSED")console.log("SUPERVISOR port closed");else process.exit(1)});s.on("timeout",()=>{s.destroy();process.exit(1)})' "$port" || rc=1
   fi
  done
  rm -rf -- "$root"
  test ! -e "$root" || rc=1
 fi
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
curl --fail --silent --show-error --proto '=https' --tlsv1.2 --max-time 180 -o "$root/postgresql-17.12.tar.bz2" 'https://ftp.postgresql.org/pub/source/v17.12/postgresql-17.12.tar.bz2'
printf '%s  %s\n' '9cf136a703d8ee2f83465c43be4e9e8e7930c82b0bfba13be7e2537be769ac55' "$root/postgresql-17.12.tar.bz2" | sha256sum -c -
tar -xjf "$root/postgresql-17.12.tar.bz2" -C "$root"
(
 cd "$root/postgresql-17.12" &&
 ./configure --prefix="$AG_E2E_PREFIX" --without-readline --without-zlib --without-icu &&
 make -j2 &&
 make install
) > "$root/build.log" 2>&1 || { echo 'HOLD official build failed'; tail -20 "$root/build.log"; exit 1; }
for bin in postgres initdb pg_ctl psql pg_config; do "$AG_E2E_PREFIX/bin/$bin" --version; sha256sum "$AG_E2E_PREFIX/bin/$bin"; done
"$AG_E2E_PREFIX/bin/pg_config" --configure
# No contrib/pgcrypto required: reviewed DDL uses core sha256 and gen_random_uuid.
node "$here/runner.mjs"
