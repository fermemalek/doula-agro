#!/usr/bin/env bash
set -euo pipefail

scope=${ISOLATED_SMOKE_SCOPE-startup}
completed=()
running_flow=""
report() {
  status=$?
  if [ "$scope" != startup ] && [ "$scope" != roles_read_only ] && [ "$scope" != engineer_diagnostic ]; then
    echo "Périmètre refusé : aucune recette qualifiée."
  fi
  for flow in 00 03 04 05; do
    passed=false
    for done_flow in "${completed[@]}"; do
      if [ "$done_flow" = "$flow" ]; then passed=true; fi
    done
    if [ "$passed" = true ]; then
      printf 'Flux %s : PASS.\n' "$flow"
    elif [ "$running_flow" = "$flow" ]; then
      printf 'Flux %s : ÉCHEC ou interruption (exit %s).\n' "$flow" "$status"
    else
      printf 'Flux %s : NON EXÉCUTÉ dans ce lancement.\n' "$flow"
    fi
  done
  printf '%s\n' "Flux 01 formulaire réel NON QUALIFIÉ." "Flux 02 Auth réel NON QUALIFIÉ." "Aucun test OPPO ; aucune transaction métier qualifiée."
  if [ "$scope" = engineer_diagnostic ]; then
    echo "Flux 03 diagnostic isolé; 04/05 non exécutés; aucune assertion assouplie."
  elif [ "$scope" = roles_read_only ]; then
    echo "Flux 03/04/05 limités à navigation et session locale fictive ; aucun compte réel connecté."
  else
    echo "Flux 00 limité au démarrage sans connexion."
  fi
}
trap 'report > maestro-isolated-status.txt; if [ -f maestro-isolated-status.txt.diagnostic ]; then cat maestro-isolated-status.txt.diagnostic >> maestro-isolated-status.txt; rm -f maestro-isolated-status.txt.diagnostic; fi' EXIT
case "$scope" in startup|roles_read_only|engineer_diagnostic) ;; *) echo 'Refus : périmètre inconnu.'; exit 1;; esac

mkdir -p maestro-isolated-debug
# Official Maestro CLI release, exact asset SHA-256 from GitHub release metadata.
export MAESTRO_CLI_NO_ANALYTICS=true
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
export MAESTRO_DISABLE_UPDATE_CHECK=true
unset MAESTRO_CLOUD_API_KEY MAESTRO_TEST_EMAIL MAESTRO_TEST_PASSWORD
maestro_tmp=$(mktemp -d)
archive="$maestro_tmp/maestro.zip"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 \
  --output "$archive" "https://github.com/mobile-dev-inc/Maestro/releases/download/cli-2.11.0/maestro.zip"
printf '%s  %s\n' '5384593cb4e7a106489e75a821d157dd43f4e438df6bc308b72e82c685e1283a' "$archive" | sha256sum --check --status
unzip -tq "$archive" > /dev/null
unzip -q "$archive" -d "$maestro_tmp"
maestro="$maestro_tmp/maestro/bin/maestro"
test -x "$maestro"
"$maestro" --version
# Fail closed even if this script is called separately from the guarded workflow step.
APK=android/app/build/outputs/apk/debug/doula-agro-debug.apk
test -f "$APK"
BUILD_TOOLS_DIR=$(ls -d "${ANDROID_HOME}/build-tools/"* | sort -V | tail -n 1)
BADGING=$("$BUILD_TOOLS_DIR/aapt2" dump badging "$APK")
PERMS=$("$BUILD_TOOLS_DIR/aapt2" dump permissions "$APK")
if ! grep -Fq "package: name='com.fermemalek.doulaagro.test'" <<< "$BADGING"; then
  echo "Refus : identifiant APK TEST non confirmé."
  exit 1
fi
if ! grep -Fq "android.permission.CAMERA" <<< "$PERMS" || grep -Fq "android.permission.INTERNET" <<< "$PERMS"; then
  echo "Refus : absence d'INTERNET non confirmée dans APK TEST."
  exit 1
fi
MANIFEST_TREE=$("$BUILD_TOOLS_DIR/aapt2" dump xmltree "$APK" --file AndroidManifest.xml)
if [ -z "$MANIFEST_TREE" ] || grep -Fq "android.permission.INTERNET" <<< "$MANIFEST_TREE"; then
  echo "Refus : déclaration réseau détectée ou manifest APK illisible."
  exit 1
fi
python3 -I .github/scripts/verify-isolated-apk-manifest.py <<< "$MANIFEST_TREE"
echo "PASS: APK TEST sans permission INTERNET (permissions et arbre binaire)."
adb install -r "$APK"
run_flow() {
  case "$1" in
    00) file=.maestro/00-isolated-launch-smoke.yaml ;;
    03) file=.maestro/03-isolated-engineer-readonly.yaml ;;
    04) file=.maestro/04-isolated-admin-readonly.yaml ;;
    05) file=.maestro/05-isolated-executor-readonly.yaml ;;
    *) echo 'Refus : flux inconnu.'; exit 1 ;;
  esac
  running_flow=$1
  if [ "$scope" = engineer_diagnostic ] && [ "$1" = 03 ]; then
    # bounded, exact role path unchanged; only approved step classification leaves runner.
    local diagnostic_tmp flow_log flow_status
    diagnostic_tmp=$(mktemp -d)
    flow_log="$diagnostic_tmp/maestro.log"
    flow_status=0
    "$maestro" test "$file" --debug-output "$diagnostic_tmp/debug" > "$flow_log" 2>&1 || flow_status=$?
    if [ "$flow_status" != 0 ]; then
      if grep -Fq 'Tap on "^Ingénieur Test \(Zeinab fictive — AR\)$"... COMPLETED' "$flow_log" &&
         grep -Fq 'Assert that "فضاء المهندس" is visible... FAILED' "$flow_log"; then
        echo "DIAG: exact engineer tap reported complete; Arabic title assertion failed."
        python3 -I .github/scripts/diagnose-isolated-engineer.py >> maestro-isolated-status.txt.diagnostic || true
      else
        echo "DIAG: failure did not match exact scoped observation; no hierarchy collected." > maestro-isolated-status.txt.diagnostic
      fi
    fi
    rm -rf -- "$diagnostic_tmp"
    if [ "$flow_status" != 0 ]; then return "$flow_status"; fi
  else
    "$maestro" test "$file" --debug-output "maestro-isolated-debug/$1"
  fi
  completed+=("$1")
  running_flow=""
}
if [ "$scope" = startup ]; then
  run_flow 00
elif [ "$scope" = engineer_diagnostic ]; then
  run_flow 03
else
  run_flow 03
  run_flow 04
  run_flow 05
fi
