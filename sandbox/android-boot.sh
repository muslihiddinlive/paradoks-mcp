#!/usr/bin/env bash
# Android emulyatorni (KVM bilan) fonda ishga tushiradi va to'liq yuklanishini kutadi.
set -u
export ANDROID_HOME="${ANDROID_HOME:-/usr/local/lib/android/sdk}"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
IMG="system-images;android-34;google_apis;x86_64"
yes | sdkmanager --licenses > /dev/null 2>&1
sdkmanager --install "emulator" "platform-tools" "$IMG" > sdk.log 2>&1 || { echo "sdkmanager xato:"; tail -20 sdk.log; exit 1; }
echo no | avdmanager create avd -n sbx -k "$IMG" -d pixel_6 --force > avd.log 2>&1 || { echo "avd xato:"; tail -20 avd.log; exit 1; }
nohup emulator -avd sbx -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -no-snapshot -camera-back none -camera-front none > emulator.log 2>&1 &
disown -a 2>/dev/null || true
adb wait-for-device
for i in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 3
done
if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" != "1" ]; then echo "emulyator yuklanmadi:"; tail -30 emulator.log; exit 1; fi
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
echo "ANDROID_BOOTED $(adb shell getprop ro.build.version.release | tr -d '\r')"
