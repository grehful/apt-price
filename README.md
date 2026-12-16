# 단지 시세 🏢

관심 있는 아파트 단지를 추가해 두고, **네이버 부동산 매물 호가**를 평형별(매매·전세)로 모아 보는 안드로이드 앱입니다.

- 단지명을 입력하면 네이버 부동산에서 단지를 찾아 추가
- 바로 못 찾으면 앱 안에서 네이버 부동산 화면이 열림 → 단지 화면에서 **[이 단지 추가]**
- 평형별 매매/전세 호가 범위와 매물 수 표시, 단지별·전체 새로고침
- **[네이버에서 보기]**: 앱 안에서 해당 단지의 네이버 부동산 화면(실거래가, 매물 상세)
- 목록은 휴대폰 안에만 저장됩니다

## 설치

1. 휴대폰에서 https://github.com/grehful/apt-price/releases/latest/download/apt-price.apk 열기 (바로 다운로드)
2. 휴대폰에서 APK 설치 ("출처를 알 수 없는 앱" 허용 필요)

## 직접 빌드 (Ubuntu)

```bash
sudo apt-get install -y aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
./android/build.sh        # → android/build/apt-price.apk
```

`android/debug.keystore` 는 시험용 서명 키입니다 (같은 키로 빌드해야 지우지 않고 업데이트 설치 가능).

## 참고

- 가격은 매물 **호가**이며 실거래가가 아닙니다.
- 네이버가 요청을 막거나 응답 형식을 바꾸면 자동 시세가 안 나올 수 있어요. 그때도 [네이버에서 보기]로 확인할 수 있습니다.
