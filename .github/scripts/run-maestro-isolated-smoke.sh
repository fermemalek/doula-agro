#!/usr/bin/env bash
set -euo pipefail

report() {
  status=$?
  if [ "$status" -eq 0 ]; then
    echo "Smoke 00 démarrage isolé non authentifié : PASS."
  else
    echo "Smoke 00 démarrage isolé non authentifié : ÉCHEC (exit $status)."
  fi
  printf '%s\n' "Flux 01 formulaire réel NON QUALIFIÉ." "Flux 02 Auth NON QUALIFIÉ." "Aucun compte réel ou fictif connecté ; aucun test OPPO."
}
trap 'report > maestro-isolated-status.txt' EXIT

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
"$maestro" test .maestro/00-isolated-launch-smoke.yaml --debug-output maestro-isolated-debug
