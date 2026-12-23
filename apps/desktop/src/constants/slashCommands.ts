export interface SlashCommand {
  name: string;
  description: string;
  hint?: string;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { name: "settings", description: "설정 열기" },
  { name: "model", description: "모델 선택/변경", hint: "<provider/model>" },
  { name: "thinking", description: "Thinking 강도 설정", hint: "<level>" },
  { name: "compact", description: "컨텍스트 압축" },
  { name: "name", description: "세션 이름 설정", hint: "<이름>" },
  { name: "export", description: "세션 내보내기 (기본: HTML 대화상자)", hint: "[경로]" },
  { name: "new", description: "새 세션" },
  { name: "fork", description: "세션 포크" },
  { name: "clone", description: "현재 위치에서 세션 복제" },
  { name: "session", description: "세션 정보/통계" },
  { name: "copy", description: "마지막 답변 클립보드 복사" },
  { name: "resume", description: "저장된 세션 목록 펼치기" },
  { name: "reload", description: "스킬/MCP 새로고침" },
  { name: "trust", description: "프로젝트 신뢰 저장" },
  { name: "hotkeys", description: "단축키 보기" },
  { name: "changelog", description: "체인지로그/업데이트" },
];
