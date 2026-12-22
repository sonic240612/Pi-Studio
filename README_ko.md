<p align="center">
  <img src="assets/pi-studio-banner.svg" width="900" alt="Pi Studio" />
</p>

<p align="center">
  <a href="README.md">🇺🇸 English</a> &nbsp;·&nbsp; <a href="#실행">빠른 시작</a> &nbsp;·&nbsp; <a href="#기능">기능</a> &nbsp;·&nbsp; <a href="#구조">구조</a> &nbsp;·&nbsp; <a href="#패키징-windows-nsis-인스톨러">패키징</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" alt="Electron 45" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Windows-x64-0078D6?logo=windows&logoColor=white" alt="Windows x64" />
  <img src="https://img.shields.io/badge/License-MIT-green" alt="MIT License" />
</p>

<p align="center">
  pi 에이전트 위에 올린 데스크톱 GUI — 동시 세션, 스트리밍 채팅, 스킬, MCP, 업데이트.
</p>

---

pi 에이전트(CLI/TUI) 위에 씌우는 데스크톱 GUI입니다. **Electron + React**로 구현했으며 pi SDK를 인프로세스(`createAgentSession`)로 연동합니다. CLI와 동일하게 여러 세션을 동시 실행하면서 스트리밍 채팅, 스킬, MCP, 업데이트를 관리합니다.

GUI 상태는 `~/.pi-studio/`에만 저장합니다. pi가 관리하는 파일(sessions/, settings.json, 스킬, mcp.json)은 각자의 규칙대로만 편집합니다.

## 실행

```bash
npm install          # 워크스페이스 설치 (루트에서)
npm run build        # packages/shared + apps/desktop 빌드
npm start            # Electron 앱 실행
```

Windows에서는 루트의 `pi-studio-test.bat`으로 원클릭 실행할 수 있습니다 (빌드 후 모델 프리셋을 지정하여 실행합니다).

개발 모드는 아래와 같습니다:

```bash
npm run dev          # Vite dev 서버 (HMR)
# 별도 터미널에서 npm start 실행 (VITE_DEV_SERVER_URL 지정 시 dev 서버 사용)
```

모델은 `PI_GUI_MODEL="provider/model"` 환경 변수로 지정할 수 있습니다 (예: `my-provider/my-model`). 다만 설정 창에서 지정한 기본 프로바이더/모델이 환경변수보다 우선합니다.

초기 창 크기는 디스플레이에 따라 조정됩니다: 작업 영역 1920×1080에서는 1500×950으로 열리고, 다른 해상도는 너비·높이 비율을 각각 적용합니다 (최소 950×640).

자동 스모크(SDK 왕복 + 앱 스크린샷)는 다음과 같이 실행합니다:

```bash
cd apps/desktop
PI_GUI_MODEL=... PI_GUI_AUTOSMOKE=1 PI_GUI_SHOT=../screenshots/out.png npx electron .
```

상대 경로는 `apps/desktop` 기준(앱 디렉토리)으로 해석됩니다. UI 회귀 스크린샷(정렬 메뉴/토스트/슬래시 메뉴/설정/스트리밍 등)은 `PI_GUI_UIEVID=1`과 `PI_GUI_SHOT1..13`으로 자동 촬영합니다. 검증 스크린샷은 `screenshots/` 폴더에서 관리하며 git에 올리지 않습니다.

CDP 기반 라이브 검증 스크립트도 제공합니다. Electron을 디버깅 포트와 함께 띄운 뒤 실행합니다:

```bash
cd apps/desktop
npx electron . --remote-debugging-port=9222 &   # 별도 터미널
node scripts/cdp-verify.mjs    # 자유 스크롤 / 도구 실행 표시 / Ctrl+T·O / 큐잉
node scripts/cdp-verify2.mjs   # 큐 패널: 디스패치 버블, 칩 클릭으로 편집
node scripts/cdp-verify3.mjs   # 큐 행 버튼(지금 실행 / 편집 / 제거) + 전송/중단 동시 표시
node scripts/event-probe.mjs   # SDK 이벤트 시퀀스 프로브(thinking / 도구 호출 순서)
```

## 패키징 (Windows NSIS 인스톨러)

```bash
cd apps/desktop
npm run dist         # = build + electron-builder --win nsis --x64
# → release/pi-studio-<version>-setup.exe
```

## 기능

### 세션
- 세션을 생성(디렉토리 선택), 전환, 목록, 이름 변경(행 호버 연필 버튼, 인라인 편집), 삭제, 재개, 포크를 지원합니다
- **재시작 시 세션 복원**: 가장 최근에 사용한 세션을 이력과 함께 자동으로 다시 엽니다(첫 실행일 때만 새 세션 생성)
- 다중 세션을 동시 실행하며 세션별로 실시간 스트리밍을 받습니다. 열려 있는 세션은 행 왼쪽에 초록색 점으로 표시되고, 호버 시 X 버튼으로 세션만 닫을 수 있습니다(파일 유지), 휴지통은 파일 삭제입니다
- 저장된 세션 브라우저를 제공합니다: 프로젝트(cwd)별 그룹핑, **정렬 메뉴**(최근 사용순/오래된 순/이름순, 폴더별↔플랫), 호버 미리보기
- 프로젝트 헤더에 호버하면 `+`와 `⋮` 버튼이 나타납니다: `+`는 해당 프로젝트에서 새 세션을 열고, `⋮` 메뉴에서 프로젝트 이름 설정(인라인 편집), 맨 위로 고정, 파일 탐색기에서 열기, 프로젝트 삭제(저장된 세션 전체 삭제)를 할 수 있습니다. 이름·고정은 `~/.pi-studio/config.json`의 `projectPrefs`에 저장됩니다
- 세션 전환 시 클릭 즉시 하이라이트가 붙고 채팅은 스켈레톤 로딩 화면으로 비워졌다가 메시지가 채워집니다
- 상단 바에는 선택된 세션의 이름과 경로를 함께 표시합니다
- 모델·thinking 강도 선택기, 수동 컴팩션, 컨텍스트 게이지(%)를 제공합니다

### 채팅
- 마크다운 스트리밍(코드 하이라이트 + 복사 버튼), 도구 카드(실시간 시작/결과), thinking 블록을 표시합니다
- **Thinking... 실시간 표시**: 스트리밍 중 자동으로 펼쳐지고, delta를 60ms 단위로 배칭하며 메시지를 memo화하여 렌더링 지연을 제거합니다
- **자유 스크롤**: 스트리밍 중에도 위로 스크롤하면 강제 하단 고정 없이 자유롭게 볼 수 있고, 맨 아래로 버튼으로 복귀합니다. 콘텐츠 높이 변화(펼침 포함)에도 하단에 붙은 상태면 자동으로 따라갑니다
- **Worked for 그룹**: 턴마다 `Worked for Ns` 접기/펼치기로 도구·thinking을 부드럽게 접고 펼칩니다
- 채팅 내 링크는 항상 OS 기본 브라우저에서 열립니다(앱 내 이동 차단)
- **도구 실행 피드백**: 도구 실행 중에는 스피너와 "실행 중…" 표시가 뜨고 인자가 펼쳐져 멈춘 것 같이 보이지 않습니다
- **단축키**: Ctrl+T로 thinking 블록, Ctrl+O로 도구 블록을 펼치거나 접습니다(pi CLI 기본 단축키)
- **Ctrl+Enter 스티어**: 실행 중 입력한 메시지를 현재 턴의 도구 실행 후 주입(steer)합니다. 컴포저 밖 포커스에서도 동작
- **세션 드래그 참조**: 저장된 세션/열린 세션을 채팅 영역으로 끌어오면 🔗 참조 칩이 추가되고, 전송 시 `참조 세션:` 경로 목록이 메시지에 포함됩니다
- **터미널 탭**: 상단 바 맨 오른쪽 패널 토글 버튼(SVG)으로 우측 패널에 pi CLI TUI를 열고, 채팅과 패널 사이의 핸들을 드래그해 너비를 조절할 수 있습니다. 같은 세션(`pi --session <path>`)을 양쪽 UI에서 사용합니다. 탭 바의 + 로 추가/닫기(node-pty 헬퍼 프로세스 + xterm)
- **양방향 실시간 동기화**(텔레그램 브리지식): 세션 파일 공유 + `pi-studio-sync` 확장기(pi 프로세스 자동 로드). GUI는 사용자 메시지 전송 직후/턴 종료 시 hidden 마커를 쓰고, 확장기가 마커 사이의 GUI 메시지를 `pi.sendMessage` 커스텀 메시지로 TUI 세션에 실시간 주입(`Pi Studio · 사용자/어시스턴트` 라벨 렌더). TUI 턴은 GUI의 세션 파일 워처가 감지해 채팅에 반영 → 재시작/resume 없이 양방향 연동
- **다음 메시지 큐**: 실행 중 보내면 대기열(follow-up)에 넣고, 현재 실행이 끝난 뒤 순서대로 자동 전송합니다. 대기 중일 때는 입력창 위 "대기열" 패널(개수/접기)에 줄 단위로 쌓이고 채팅창에는 순서가 되어 전송될 때 버블이 올라옵니다. 줄마다 버튼: → 지금 실행(현재 작업 중단 후 바로 전송), ✎ 입력창으로 내려 수정, 🗑 대기열에서 제거
- **전송/중단 버튼 동시 표시**: 실행 중에도 보내기 버튼이 유지되고 중단 버튼이 함께 표시됩니다
- 전송한 질문은 **세션별 히스토리**로 저장되어 입력창에서 ↑/↓로 호출할 수 있습니다
- 중단은 Esc, 단축키는 Ctrl+N(새 세션) / Ctrl+T(thinking) / Ctrl+O(도구)입니다
- 보낸 메시지에 마우스를 올리면 **복사 버튼**이 나타납니다
- 첨부는 드래그&드롭, 클립보드 이미지 붙여넣기, 파일 피커, 첨부 칩으로 지원합니다

### 슬래시 명령어 (`/`)
입력창에 `/`를 입력하면 자동완성 메뉴가 나타나며 ↑/↓로 이동하고 Tab/Enter로 선택합니다. **설치된 패키지(pi install)의 확장 명령어, 프롬프트 템플릿, 스킬 명령어(`/skill:name`)를 세션마다 자동 감지**하여 목록에 표시하며, GUI 내장 명령어가 아닌 것은 CLI와 동일하게 세션에 전달되어 실행됩니다. 확장의 알림/선택/확인/입력/에디터 UI는 토스트와 **인-GUI 모달**(선택지 버튼·확인/취소·텍스트 입력)로 렌더링됩니다(네이티브 Windows 다이얼로그 미사용). `ui.custom` 오버레이 컴포넌트도 GUI 모달로 렌더링되며(↑/↓/Enter/Esc 키 입력 전달), RPC 폴백으로 전환되는 `ui.select`/`ui.input` 경로도 같은 모달로 처리됩니다. 확장이 `getArgumentCompletions`를 선언하면 인자 자동완성도 지원합니다. 내장 명령어:

`/settings` `/model <provider/model>` `/thinking <level>` `/compact` `/name <이름>` `/export [경로]` `/new` `/fork` `/clone` `/session` `/copy` `/resume` `/reload` `/trust` `/hotkeys` `/changelog`

### 스킬 / MCP / 업데이트
- 스킬: 글로벌 설치(`~/.pi/agent/skills`; local/git/npm), 목록/삭제, **세션별 on/off**(`~/.pi-studio/skill-profiles.json`)를 지원합니다
- MCP: 서버 추가(stdio/http, exposure)/제거/토글/로그인/상태확인을 제공하며 `pi mcp`에 위임합니다
- 업데이트: 시작 시 확인(pi 자체 + npm 패키지), CHANGELOG/버전 표시, `pi update` 위임을 제공합니다

### 기타
- 다크/라이트 테마(SVG 아이콘 토글), HTML 내보내기, 프로젝트 신뢰 배너를 제공합니다
- 오류/알림은 **토스트**로 표시되며 닫기 버튼과 자동 소멸을 지원합니다
- 설정 GUI는 왼쪽 설정 버튼 또는 `/settings`로 엽니다: 기본 프로바이더/모델/thinking, steeringMode, followUpMode, defaultProjectTrust, hideThinkingBlock, enableSkillCommands
- **프로바이더 연결(pi auth 동일)**: 설정에서 프로바이더별 연결 상태 확인, 브라우저 로그인(터미널 탭에서 `pi auth login <provider>` 실행), API 키 저장(auth.json 영속화), 로그아웃
- 기본 프로바이더를 바꾸면 해당 프로바이더에 속하지 않는 기본 모델은 자동으로 비워집니다

## 구조

```
pi-studio/
├── packages/shared/          # IPC 타입 계약 (PiStudioApi, 이벤트 envelopes)
├── packages/pi-studio-sync/  # pi 확장: GUI↔TUI 양방향 동기화 브리지
├── screenshots/              # 검증 스크린샷 (git 미추적)
└── apps/desktop/
    ├── electron/
    │   ├── main.ts           # 창(디스플레이별 크기, 아이콘) + IPC 라우팅 + 외부 링크 가드 + UIEVID/AUTOSMOKE
    │   ├── preload.ts        # contextBridge + 테스트 훅
    │   └── services/
    │       ├── pi-service.ts      # AgentSession 멀티호스트, 포크/신뢰, 스킬 프로필, 저장 세션 이름 변경
    │       ├── skill-service.ts   # 글로벌 스킬 스토어 + 설치(local/git/npm)
    │       ├── mcp-service.ts     # mcp.json 관리 + pi mcp CLI 위임
    │       └── update-service.ts  # 레지스트리 버전 확인 + pi update 위임
    ├── src/App.tsx           # 렌더러 (사이드바/채팅/모달/토스트/슬래시)
    └── scripts/              # smoke / milestone / 스트리밍 타이밍 / 이벤트 프로브 / CDP 검증
```

상세 계획은 `../PLAN.md`를 참고해 주십시오.

## 라이선스

[MIT License](LICENSE)
