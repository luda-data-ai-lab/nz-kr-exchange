import { describe, expect, it } from "vitest";
import { editorAfterToggle, quizDraft, type LearningEditorState } from "./learning-editor";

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

describe("quiz answer selection", () => {
  it("does not substitute the first answer when the selected choice is removed", () => {
    const selected = quizDraft(["Hello", "Goodbye", "Thanks"], 2);
    expect(selected.correctIndex).toBe(2);
    expect(quizDraft(selected.choices.slice(0, 2), selected.correctIndex).correctIndex).toBeNull();
  });

  it("requires an explicit new selection after the selected text is cleared", () => {
    const cleared = quizDraft(["Hello", "  "], 1);
    expect(cleared.correctIndex).toBeNull();
    expect(quizDraft(["Hello", "New answer"], cleared.correctIndex).correctIndex).toBeNull();
    expect(quizDraft(["Hello", "New answer"], 1).correctIndex).toBe(1);
  });

  it("keeps a valid selection when another choice is edited", () => {
    expect(quizDraft(["New answer", "Goodbye"], 1).correctIndex).toBe(1);
  });
});
