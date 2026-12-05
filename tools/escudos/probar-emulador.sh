#!/usr/bin/env bash
# Prueba la app en el emulador (lo usa .github/workflows/diagnostico-android.yml):
# la abre, entra a un episodio, toca el reproductor y muestra qué bloquearon los Escudos.
set -u
APK=android/app/build/outputs/apk/release/app-release.apk
adb install -r "$APK"
adb logcat -c
adb shell pm grant lat.animetrix.app android.permission.POST_NOTIFICATIONS || true
adb shell am start -W -n lat.animetrix.app/.MainActivity || true
sleep 25
echo "===== REPRODUCTOR ====="
adb shell "am start -W -a android.intent.action.VIEW -d 'https://www.animetrix.lat/ver?t=anime&id=312359&se=1&ep=1' lat.animetrix.app" || true
sleep 35
SIZE=$(adb shell wm size | tail -1 | sed 's/.*: //; s/\r//')
W=${SIZE%x*}; H=${SIZE#*x}
echo "pantalla ${W}x${H}"
adb shell input tap $((W/2)) $((H*22/100)) || true
sleep 25
adb shell input tap $((W/2)) $((H*22/100)) || true
sleep 25
adb exec-out screencap -p > pantalla.png || true
echo "===== CAPTURA (base64) ====="
base64 -w 0 pantalla.png | fold -w 50000 | sed 's/^/IMGB64 /' || true
echo
echo "===== PROCESO ====="; adb shell pidof lat.animetrix.app || echo "la app NO está corriendo"
echo "===== ERRORES ====="; adb logcat -d -b crash || true
echo "===== ACTIVIDAD ====="; adb shell dumpsys activity activities | grep -E "topResumedActivity" || true
echo "===== ESCUDOS ====="; adb logcat -d -s Escudos:I | tail -60 || true
echo "===== WEB ====="; adb logcat -d | grep -iE "chromium.*(Uncaught|ERR_)" | tail -30 || true
