import { describe, expect, it } from "vitest";
import { editorAfterToggle, type LearningEditorState } from "./learning-editor";

describe("learning editor draft", () => {
  it("keeps the same editor when toggling a different item or while creating", () => {
    const draft: LearningEditorState = { active: true };
    const entry = {
      id: "q", active: true, sortOrder: 0, promptKo: "질문", promptEn: "Question",
      choices: ["a", "b"], correctIndex: 0, explanationKo: "해설", explanationEn: "Explanation",
    };
    const editing = { entry, active: false };
    expect(editorAfterToggle(draft, "other", false)).toBe(draft);
    expect(editorAfterToggle(editing, "other", true)).toBe(editing);
    expect(editorAfterToggle(null, "q", false)).toBeNull();
  });

  it("updates the edited item's active setting without replacing its entry", () => {
    const entry = {
      id: "q", active: true, sortOrder: 0, promptKo: "질문", promptEn: "Question",
      choices: ["a", "b"], correctIndex: 0, explanationKo: "해설", explanationEn: "Explanation",
    };
    const editor = editorAfterToggle({ entry, active: true }, "q", false);
    expect(editor?.active).toBe(false);
    expect(editor?.entry).toBe(entry);
  });
});
