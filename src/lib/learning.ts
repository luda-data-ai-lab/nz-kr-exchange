export const learningKinds = ["topics", "phrases", "quizzes"] as const;
export type LearningKind = (typeof learningKinds)[number];

export const topicCadences = ["DAILY", "WEEKLY"] as const;
export type TopicCadence = (typeof topicCadences)[number];
export const phraseCategories = ["GREETING", "DAILY", "SCHOOL", "CULTURE", "ENCOURAGEMENT"] as const;

export const learningFields = {
  topics: { titleKo: 120, titleEn: 120, questionKo: 400, questionEn: 400, starterKo: 400, starterEn: 400 },
  phrases: { phraseKo: 160, phraseEn: 160, pronunciationKo: 200, pronunciationEn: 200, exampleKo: 400, exampleEn: 400 },
  quizzes: { promptKo: 400, promptEn: 400, explanationKo: 400, explanationEn: 400 },
} as const;
export const maxChoiceLength = 160;

type LearningFields = typeof learningFields;
export type LearningContent = {
  topics: Record<keyof LearningFields["topics"], string> & { cadence: string };
  phrases: Record<keyof LearningFields["phrases"], string> & { category: string };
  quizzes: Record<keyof LearningFields["quizzes"], string> & { choices: string[]; correctIndex: number };
};

type StudentQuiz = Pick<LearningContent["quizzes"], "promptKo" | "promptEn" | "choices">;
export type StudentTopic = LearningContent["topics"] & { id: string };
export type LearningEditorEntry<K extends LearningKind> = LearningContent[K] & {
  id: string; active: boolean; sortOrder: number;
};
type Page<T> = T & { offset: number; limit: number; hasMore: Record<LearningKind, boolean> };
export type LearningCatalog = Page<{
  featuredDaily: StudentTopic | null;
  featuredWeekly: StudentTopic | null;
  topics: StudentTopic[];
  phrases: (LearningContent["phrases"] & { id: string })[];
  quizzes: (StudentQuiz & { id: string })[];
}>;
export type AdminLearningCatalog = Page<{ [K in LearningKind]: LearningEditorEntry<K>[] }>;
export type QuizGrade = Pick<LearningContent["quizzes"], "correctIndex" | "explanationKo" | "explanationEn"> & {
  questionId: string;
  correct: boolean;
};
