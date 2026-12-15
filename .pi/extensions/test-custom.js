// Test extension: verifies the ui.custom overlay bridge in Pi Studio,
// using the same matchesKey-style raw key sequences the real TUI uses.
import { matchesKey } from "@earendil-works/pi-tui";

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
      const options = ["항목A", "항목B", "항목C"];
      const result = await ctx.ui.custom((tui, theme, kb, done) => {
        let index = 0;
        return {
          render: (w) => [
            `오버레이 위저드 (args: ${args || "없음"})`,
            "",
            ...options.map((o, i) => (i === index ? ` › ${o}  (선택됨)` : `   ${o}`)),
            "",
            "↑/↓ 이동, Enter 선택, Esc 취소",
          ],
          handleInput: (data) => {
            if (matchesKey(data, "up")) index = (index + options.length - 1) % options.length;
            else if (matchesKey(data, "down")) index = (index + 1) % options.length;
            else if (matchesKey(data, "enter")) done(options[index]);
            else if (matchesKey(data, "escape")) done(undefined);
          },
          dispose() {},
        };
      });
      ctx.ui.notify(`tcmd 결과: ${result ?? "취소됨"}`, "info");
    },
  });
}