#!/usr/bin/env bash
# 안드로이드 APK 빌드 (Android Studio/Gradle 없이 Ubuntu 패키지 도구만 사용)
#
#   sudo apt-get install -y aapt apksigner zipalign dalvik-exchange android-sdk-platform-23 openjdk-17-jdk-headless
#   ./android/build.sh            → android/build/apt-price.apk
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
OUT="$HERE/build"
SDK="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
KEYSTORE="$HERE/debug.keystore"

for tool in aapt zipalign apksigner javac; do
  command -v "$tool" >/dev/null || { echo "필요한 도구가 없습니다: $tool" >&2; exit 1; }
done
DX="$(command -v dx || echo /usr/lib/android-sdk/build-tools/debian/dx)"
[ -x "$DX" ] || { echo "dx 가 없습니다" >&2; exit 1; }
[ -f "$SDK" ] || { echo "android.jar 가 없습니다: $SDK" >&2; exit 1; }

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/assets/www"

echo "== 웹 화면 복사"
cp "$ROOT"/web/{index.html,app.js,naver.js,naver-inject.js,style.css} "$OUT/assets/www/"

echo "== 리소스 (R.java)"
aapt package -f -m -J "$OUT/gen" -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -I "$SDK"

echo "== 자바 컴파일"
find "$HERE/src" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -nowarn -encoding UTF-8 --release 8 -classpath "$SDK" -d "$OUT/classes" @"$OUT/sources.txt"

echo "== dex 변환"
"$DX" --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/classes"

echo "== APK 묶기"
aapt package -f -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -A "$OUT/assets" -I "$SDK" -F "$OUT/unsigned.apk"
(cd "$OUT" && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "== 서명"
apksigner sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --min-sdk-version 26 --out "$OUT/apt-price.apk" "$OUT/aligned.apk"
apksigner verify "$OUT/apt-price.apk"

echo "완료: $OUT/apt-price.apk ($(du -h "$OUT/apt-price.apk" | cut -f1))"
