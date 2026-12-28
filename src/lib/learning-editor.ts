import type { LearningEditorEntry, LearningKind } from "./learning";

export type EditorEntry = { [K in LearningKind]: LearningEditorEntry<K> }[LearningKind];
export type LearningEditorState = { entry?: EditorEntry; active: boolean };

export function editorAfterToggle(editor: LearningEditorState | null, id: string, active: boolean) {
  return editor?.entry?.id === id ? { ...editor, active } : editor;
}

export type QuizDraft = { choices: string[]; correctIndex: number | null };

export function quizDraft(choices: string[], correctIndex: number | null): QuizDraft {
  return { choices, correctIndex: correctIndex !== null && choices[correctIndex]?.trim() ? correctIndex : null };
}
