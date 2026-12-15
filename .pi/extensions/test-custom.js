// Test extension: verifies the ui.custom overlay bridge in Pi Studio.
export default function (pi) {
  pi.registerCommand("tcmd", {
    description: "Test ui.custom overlay bridge",
    getArgumentCompletions: (prefix) => {
      const all = ["옵션-가", "옵션-나", "옵션-다"];
      return all
        .filter((v) => v.startsWith(prefix))
        .map((v) => ({ value: v, label: v, description: "테스트 옵션" }));
    },
    handler: async (args, ctx) => {
      let picked = "취소됨";
      const result = await ctx.ui.custom((tui, theme, kb, done) => ({
        render: (w) => [
          `커스텀 오버레이 테스트 (args: ${args || "없음"})`,
          "",
          "  항목A",
          "  항목B",
          "",
          "↑/↓ 이동, Enter 선택, Esc 취소",
        ],
        handleInput: (key) => {
          if (key === "Enter") {
            done("오버레이-확인");
          } else if (key === "Escape") {
            done(undefined);
          }
        },
        dispose() {},
      }));
      picked = result ?? "취소됨";
      ctx.ui.notify(`tcmd 결과: ${picked}`, "info");
    },
  });
}