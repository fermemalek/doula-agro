#!/usr/bin/env bash
set -euo pipefail
mkdir -p maestro-artifacts
serial="${ANDROID_SERIAL:-emulator-5554}"
[[ "$serial" =~ ^emulator-[0-9]+$ ]] || { echo "Refusing non-emulator device"; exit 2; }
export ANDROID_SERIAL="$serial"
ADB=(adb -s "$serial")
apk="maestro-artifacts/doula-agro-android-isolated-test.apk"
package="com.fermemalek.doulaagro.test"
test -s "$apk"
command -v maestro
maestro --version
# Require a real boot AND a live package manager, rather than trusting a running process.
ready=0
for i in $(seq 1 90); do
  state=$("${ADB[@]}" get-state 2>/dev/null || true)
  boot=$("${ADB[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
  package_service=$("${ADB[@]}" shell service check package 2>/dev/null | tr -d '\r' || true)
  if [[ "$state" == device && "$boot" == 1 && "$package_service" == *"found"* && "$package_service" != *"not found"* ]]; then
    ready=1
    break
  fi
  sleep 2
done
if [[ "$ready" != 1 ]]; then
  adb devices -l > maestro-artifacts/adb-notready.txt || true
  echo "BLOCKED: emulator adb/boot/package manager not ready."
  exit 3
fi
"${ADB[@]}" shell getprop ro.build.version.sdk | tr -d '\r' | tee maestro-artifacts/android-api.txt
grep -qx '34' maestro-artifacts/android-api.txt
"${ADB[@]}" shell getprop ro.kernel.qemu | tr -d '\r' | grep -qx '1'
"${ADB[@]}" shell input keyevent 82
"${ADB[@]}" shell svc power stayon true
"${ADB[@]}" install -r "$apk" | tee maestro-artifacts/adb-install.txt
grep -q "^Success" maestro-artifacts/adb-install.txt
"${ADB[@]}" shell pm path "$package" | tee maestro-artifacts/adb-package.txt
grep -q '^package:' maestro-artifacts/adb-package.txt
# Device belongs to this ephemeral CI job. Never disturb the user's phone.
"${ADB[@]}" shell cmd connectivity airplane-mode enable
"${ADB[@]}" shell svc wifi disable
"${ADB[@]}" shell svc data disable
"${ADB[@]}" shell settings get global airplane_mode_on | tr -d '\r' | tee maestro-artifacts/offline-state.txt
grep -qx '1' maestro-artifacts/offline-state.txt
"${ADB[@]}" shell settings get global wifi_on | tr -d '\r' | tee -a maestro-artifacts/offline-state.txt | grep -qx '0'
"${ADB[@]}" shell settings get global mobile_data | tr -d '\r' | tee -a maestro-artifacts/offline-state.txt | grep -qx '0'
# Two independent outcomes; a failing accessibility smoke must not mask WebView evidence.
maestro_status=0
maestro --device "$serial" test .maestro --debug-output maestro-artifacts/maestro-ui --format JUNIT --output maestro-artifacts/maestro-junit.xml 2>&1 | tee maestro-artifacts/maestro-ui.log || maestro_status=$?
webview_status=0
node scripts/android-webview-recipe.mjs 2>&1 | tee maestro-artifacts/android-webview.log || webview_status=$?
"${ADB[@]}" logcat -d -t 2000 > maestro-artifacts/android-logcat.txt || true
printf 'Maestro status=%s\nWebView status=%s\n' "$maestro_status" "$webview_status" | tee maestro-artifacts/test-summary.txt
if [[ "$maestro_status" != 0 || "$webview_status" != 0 ]]; then exit 1; fi
