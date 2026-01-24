# lyrs-eggsong
**lyrs-eggsong**은 [Lyrs](https://github.com/organization/lyrs)의 "정상화" 당한 가사 제공자를 추가하는 자가사용 및 학습 목적의 플러그인입니다.

API 제공자, 관계자 요청시 언제든지 해당 리포지토리는 언제든지 비공개 처리될 수 있습니다.

---

## 설치 방법

1. [Lyrs](https://github.com/organization/lyrs)를 설치해주세요.

2. **lyrs-eggsong 설치**
   - [여기](https://github.com/medAndro/lyrs-eggsong/releases)에서 플러그인 zip파일을 내려받은 뒤,
   Lyrs 설정에서 [파일에서 불러오기]를 눌러 설치하세요.

4. **Lyrs 설정 변경**
   - Lyrs의 [가사 제공자] 설정을 EggSong으로 변경하세요.

---

## 샤잠 검색 보정 

샤잠 API를 연동하여 가사 검색 성공률을 개선합니다. (일어 가사의 로마자 제목(예: `Kiseki`)도 원문(`キセキ`)으로 교정합니다.)

## ⚙️ 설정 방법
1. Lyrs 설정에서 [EggSong Lyrics] 플러그인의 [세부 설정]으로 이동합니다.
2. **'샤잠 검색 보정 사용'** 스위치를 활성화하세요.
- **수동 검색**: 검색어 앞에 `??`를 붙이면(예: `??강남스타일`) 임시로 샤잠 자동 보정을 끄고 직접 검색 합니다.
<img width="694" height="121" alt="image" src="https://github.com/user-attachments/assets/190de355-282d-41f1-b397-0ed2b14c1b35" />

---

## 스크린샷

<img width="379" height="580" alt="Image" src="https://github.com/user-attachments/assets/f64ec040-b696-4820-bfb6-d40d08e02111" />

---

## 참고 자료

- [Lyrs](https://github.com/organization/lyrs)
- [lyrs-musixmatch](https://github.com/Baw-Appie/lyrs-musixmatch)
- [alsong-lyrics](https://www.npmjs.com/package/alsong-lyrics)
- [alsong-time-synced-lyrics](https://github.com/BayernMuller/alsong-time-synced-lyrics)

