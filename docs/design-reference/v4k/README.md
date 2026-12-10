# PickTeam — 4K 레퍼런스 보드 & 분리 에셋

PickTeam 리뉴얼의 **시각적 레퍼런스와 재사용 가능한 정적 리소스** 패키지입니다. 기획 문서·Vault 요구사항의 최종 사실 관계까지 검증한 설계 명세는 아닙니다. 에이전트는 이 패키지를 픽셀 단위 절대 사양이 아닌 디자인 디렉션/에셋 공급원으로 사용해야 합니다.

## 추천 파일

| 경로 | 내용 | 주의 |
|---|---|---|
| `board/original-ai-concept.png` | 사용자가 마음에 들어한 최초 생성본 원본 (1536×1024) | AI 생성 이미지, 세부 문구가 부정확할 수 있음 |
| `board/original-ai-concept-4k-upscaled.png` | 원본을 원 비율 유지하여 가로 **3840px**로 확대 | **업스케일**이며 실존하지 않는 디테일이 추가되지는 않음 |
| `board/pickteam-reference-board-4k.png` | 주요 영역을 HTML/CSS/SVG로 다시 구성한 **3840×2560** 보드 | 한글/라벨은 선명하지만 원본과 동일한 픽셀 복제는 아님 |
| `screen-references/*-vector-reference-4k.png` | 화면별 가독성이 높은 레퍼런스 (총 7개) | 데모 데이터, 일부 화면의 하단은 보드용으로 잘려 있음 |
| `assets/illustrations/landing-hero-composite.png` | 사용 가능한 **랜딩 히어로 그래픽**, 텍스트 별도 | 배경 포함한 1500×850 이미지 |
| `assets/illustrations/hero-character-cutout.png` | 투명 배경 처리를 시도한 캐릭터 PNG | AI 이미지에서 수동 추출. 캐릭터 바깥에 **배경 잔여물** 존재. 배포 전 정교한 누끼 재작업 권장 |
| `assets/backgrounds/*.svg` | 기하학 랜딩, 구름 배너, 로그인 야경 배경 | **진짜 벡터**, 텍스트를 포함하지 않으므로 재사용 용이 |
| `assets/branding/*.svg` | PickTeam 가로형 워드마크, 아이콘 마크 | 별도 제작된 **제안 로고** (상표 최종 확정본 아님) |
| `assets/icons/*.svg` | 서비스 UI용 개별 SVG 21개 | `currentColor`, React 컴포넌트로 변환 용이 |
| `design-tokens/tokens.css`, `tokens.json` | 브랜드/색상/간격/라운드/폰트 제안 토큰 | 실제 렌더링에서 WCAG 2.2 AA 별도 확인 필요 |
| `assets-manifest.json` | 주요 리소스 인덱스 | 프론트 에이전트가 먼저 읽도록 권장 |
| `source/board.html` | 이미지 보드 구성에 사용한 정적 HTML/CSS | **프로덕션 앱 구현물이 아닌 시각 참고용** 소스 |

## 적용 우선순위

1. `board/original-ai-concept.png`에서 전반적인 **톤·분위기·밀도·시각적 위계**를 파악한다.
2. `board/pickteam-reference-board-4k.png`에서 읽을 수 있는 UI 문구와 컴포넌트 구조를 참조한다.
3. `screen-references`의 개별 화면과 Vault의 정확한 역할/플로우/도메인 규칙을 대조한다.
4. 이미지로만 표현해야 할 **브랜드 일러스트 및 장식**은 `assets/`의 파일로 직접 참조한다. 폼, 카드, 버튼, 모달, 칸반은 **React + CSS 컴포넌트**로 구현한다. 이미지를 UI 조각으로 붙이지 않는다.
5. 모바일은 PC 화면을 축소하는 방식이 아닌, 작업 우선순위와 터치 사용성을 재배치하는 방식으로 설계한다.
6. 키보드·포커스·색 대비·접근 가능한 상태 텍스트 등 **WCAG 2.2 AA** 검사를 거친다. 이미지·토큰을 전달했다는 사실만으로 접근성 적합성을 보장할 수 없다.

### React 통합 예시

```tsx
<section
  className="landing-hero"
  style={{ backgroundImage: "url('/assets/illustrations/landing-hero-composite.png')" }}
>
  <div className="landing-hero__copy">
    <h1>좋은 팀이 좋은 결과를 만든다</h1>
    <p>지금, 함께할 팀원을 찾고 프로젝트를 시작하세요.</p>
    <a href="/signup">지금 시작하기</a>
  </div>
</section>
```

로고·배경·아이콘의 SVG는 `<img>` 또는 빌드 설정에 맞춰 인라인 컴포넌트로 사용할 수 있습니다. `hero-character-cutout.png`는 **배경이 완벽히 제거된 에셋이 아니므로**, 가능하면 `landing-hero-composite.png`를 사용하거나 캐릭터 누끼를 새로 제작하세요.

## 생성 정보 / 한계

- **4K란 가로 해상도 3840px를 뜻합니다.** 원본의 가로세로 비율인 3:2를 유지하기 위해 높이는 2560px입니다(3840×2160 UHD 화면비와 다름).
- 원본 AI 이미지의 작은 캐릭터를 잘라내고 확대하면 원본에 존재하지 않는 디테일이 생기지 않습니다. SVG는 크기에 무관하게 선명합니다.
- 원본 보드의 예시 데이터(프로젝트 수, 팀원, 일정, 이름, 승인 파일, 요금제)는 실제 서비스 확정 데이터가 아닙니다.
- 저작권·브랜딩 관점에서 AI 캐릭터 이미지는 기존 디자인과 유사 여부 검수를 권장합니다.
- **이미지 인쇄/배포 단계**에서는 실제 프로젝트의 디자인 토큰, 브랜드 권리, 이미지 라이선스를 검수하세요.
