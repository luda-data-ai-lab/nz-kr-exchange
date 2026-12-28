ALTER TABLE "SafetyFlag"
  DROP CONSTRAINT "SafetyFlag_context_check",
  ADD CONSTRAINT "SafetyFlag_context_check" CHECK ("context" IN (
    'signup_nickname', 'safety_check', 'learning_topic', 'learning_phrase', 'learning_quiz',
    'message', 'diary', 'comment', 'quiz'
  ));

CREATE TABLE "TopicCard" (
  "id" TEXT NOT NULL,
  "cadence" TEXT NOT NULL,
  "titleKo" TEXT NOT NULL,
  "titleEn" TEXT NOT NULL,
  "questionKo" TEXT NOT NULL,
  "questionEn" TEXT NOT NULL,
  "starterKo" TEXT NOT NULL,
  "starterEn" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "TopicCard_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TopicCard_cadence_check" CHECK ("cadence" IN ('DAILY', 'WEEKLY'))
);

CREATE INDEX "TopicCard_active_sortOrder_id_idx" ON "TopicCard"("active", "sortOrder", "id");
CREATE INDEX "TopicCard_sortOrder_id_idx" ON "TopicCard"("sortOrder", "id");

CREATE TABLE "PhraseCard" (
  "id" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "phraseKo" TEXT NOT NULL,
  "phraseEn" TEXT NOT NULL,
  "pronunciationKo" TEXT NOT NULL,
  "pronunciationEn" TEXT NOT NULL,
  "exampleKo" TEXT NOT NULL,
  "exampleEn" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PhraseCard_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PhraseCard_category_check" CHECK ("category" IN ('GREETING', 'DAILY', 'SCHOOL', 'CULTURE', 'ENCOURAGEMENT'))
);

CREATE INDEX "PhraseCard_active_sortOrder_id_idx" ON "PhraseCard"("active", "sortOrder", "id");
CREATE INDEX "PhraseCard_sortOrder_id_idx" ON "PhraseCard"("sortOrder", "id");

CREATE TABLE "QuizQuestion" (
  "id" TEXT NOT NULL,
  "promptKo" TEXT NOT NULL,
  "promptEn" TEXT NOT NULL,
  "choices" TEXT[] NOT NULL,
  "correctIndex" INTEGER NOT NULL,
  "explanationKo" TEXT NOT NULL,
  "explanationEn" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "QuizQuestion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "QuizQuestion_choices_check" CHECK (cardinality("choices") BETWEEN 2 AND 4),
  CONSTRAINT "QuizQuestion_correctIndex_check" CHECK ("correctIndex" >= 0 AND "correctIndex" < cardinality("choices"))
);

CREATE INDEX "QuizQuestion_active_sortOrder_id_idx" ON "QuizQuestion"("active", "sortOrder", "id");
CREATE INDEX "QuizQuestion_sortOrder_id_idx" ON "QuizQuestion"("sortOrder", "id");
