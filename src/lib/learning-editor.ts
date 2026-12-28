import type { LearningEditorEntry, LearningKind } from "./learning";

export type EditorEntry = { [K in LearningKind]: LearningEditorEntry<K> }[LearningKind];
export type LearningEditorState = { entry?: EditorEntry; active: boolean };

export function editorAfterToggle(editor: LearningEditorState | null, id: string, active: boolean) {
  return editor?.entry?.id === id ? { ...editor, active } : editor;
}
