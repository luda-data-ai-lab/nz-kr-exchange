"use client";

import { useState, type FormEvent } from "react";
import { phraseCategories, topicCadences, type LearningCatalog, type LearningKind, type QuizGrade } from "../lib/learning";
import { authMessage, authRequest } from "./auth-client";
import { LearningPagination, LearningSections, learningButton, learningCard, useLearningCatalog } from "./LearningControls";
import { useLocale } from "./LocaleProvider";

function Bilingual({ ko, en }: { ko: string; en: string }) {
  return <><span className="block" lang="ko">{ko}</span><span className="block text-slate-700" lang="en">{en}</span></>;
}

export function LearningHub() {
  const { locale, messages: { learning: t, auth: a } } = useLocale();
  const { catalog, error, busy, load } = useLearningCatalog<LearningCatalog>("/api/learning");
  const [kind, setKind] = useState<LearningKind>("topics");
  const [grades, setGrades] = useState<Record<string, QuizGrade>>({});
  const [grading, setGrading] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<unknown>(null);

  async function choose(nextKind: LearningKind) {
    if (nextKind === kind) return;
    if (catalog?.offset && !(await load(0))) return;
    setKind(nextKind);
  }

  async function grade(event: FormEvent<HTMLFormElement>, questionId: string) {
    event.preventDefault();
    if (grading || grades[questionId]) return;
    const selected = new FormData(event.currentTarget).get("choice");
    if (selected === null) return;
    setGrading(questionId);
    setGradeError(null);
    try {
      const result = await authRequest<QuizGrade>("/api/learning/quiz/grade", { questionId, selectedIndex: Number(selected) });
      setGrades((previous) => ({ ...previous, [result.questionId]: result }));
    } catch (cause) {
      setGradeError(cause);
    } finally {
      setGrading(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-5 py-8 [overflow-wrap:anywhere] sm:px-8">
      <header>
        <h1 className="text-3xl font-bold text-teal-950">{t.title}</h1>
        <p className="mt-3">{t.description}</p>
      </header>
      <LearningSections kind={kind} select={choose} busy={busy} />
      {error != null && <p role="alert" className="text-red-800">{authMessage(error, a.errors)}</p>}
      {busy && <p role="status">{t.loading}</p>}
      {!catalog && !busy && <button className={learningButton} onClick={() => load(0)}>{t.retry}</button>}
      {catalog && !busy && <section className="space-y-4">
        <h2 className="text-xl font-bold">{t[kind]}</h2>
        {catalog[kind].length === 0 &&
          !(kind === "topics" && catalog.offset === 0 && (catalog.featuredDaily || catalog.featuredWeekly)) &&
          <p role="status">{t.empty}</p>}
        {kind === "topics" && topicCadences.map((cadence) => {
          const cards = catalog.topics.filter((card) => card.cadence === cadence);
          const featured = catalog.offset === 0 && (cadence === "DAILY" ? catalog.featuredDaily : catalog.featuredWeekly);
          const ordered = featured ? [featured, ...cards] : cards;
          return ordered.length > 0 && <section key={cadence} className="space-y-3">
            <h3 className="font-semibold text-teal-950">{t.cadences[cadence]}</h3>
            <div className="grid gap-3 md:grid-cols-2">
              {ordered.map((card) => <article key={card.id} className={learningCard}>
                {card === featured && <p className="text-sm font-semibold text-teal-800">{t.featured}</p>}
                <h4 className="text-lg font-bold"><Bilingual ko={card.titleKo} en={card.titleEn} /></h4>
                <p><Bilingual ko={card.questionKo} en={card.questionEn} /></p>
                <div className="border-t border-slate-200 pt-3">
                  <strong>{t.starter}</strong>
                  <p><Bilingual ko={card.starterKo} en={card.starterEn} /></p>
                </div>
              </article>)}
            </div>
          </section>;
        })}
        {kind === "phrases" && <div className="grid gap-3 md:grid-cols-2">
          {catalog.phrases.map((card) => {
            const category = phraseCategories.find((value) => value === card.category);
            return <article className={learningCard} key={card.id}>
              {category && <p className="text-sm font-semibold text-teal-800">{t.categories[category]}</p>}
              <h3 className="text-lg font-bold"><Bilingual ko={card.phraseKo} en={card.phraseEn} /></h3>
              <div><strong>{t.pronunciation}</strong>
                <p><span className="block">{card.pronunciationKo}</span><span className="block">{card.pronunciationEn}</span></p></div>
              <div><strong>{t.example}</strong><p><Bilingual ko={card.exampleKo} en={card.exampleEn} /></p></div>
            </article>;
          })}
        </div>}
        {kind === "quizzes" && <>
          <p role="status" className="font-semibold">{t.score}: {Object.values(grades).filter(({ correct }) => correct).length} / {Object.keys(grades).length}</p>
          {gradeError != null && <p role="alert" className="text-red-800">{authMessage(gradeError, a.errors)}</p>}
          {catalog.quizzes.map((question) => {
            const result = grades[question.id];
            return <form key={question.id} className={learningCard} method="post" onSubmit={(event) => grade(event, question.id)}>
              <fieldset className="min-w-0 space-y-2" disabled={!!result || grading !== null}>
                <legend className="mb-3 w-full text-lg font-bold"><Bilingual ko={question.promptKo} en={question.promptEn} /></legend>
                {question.choices.map((choice, index) => (
                  <label key={index} className="flex min-w-0 items-start gap-2 rounded-lg border border-slate-200 p-2">
                    <input className="mt-1 shrink-0" type="radio" name="choice" value={index} required />
                    <span className="min-w-0">{choice}</span>
                  </label>
                ))}
                {!result && <button className={learningButton} type="submit">
                  {grading === question.id ? t.loading : t.checkAnswer}
                </button>}
              </fieldset>
              {result && <div role="status" className="rounded-lg bg-teal-50 p-3 text-teal-950">
                <strong>{result.correct ? t.correct : t.incorrect}</strong>
                <p>{t.correctAnswer}: {question.choices[result.correctIndex] ?? result.correctIndex + 1}</p>
                <p lang={locale}>{locale === "ko" ? result.explanationKo : result.explanationEn}</p>
              </div>}
            </form>;
          })}
        </>}
        <LearningPagination offset={catalog.offset} limit={catalog.limit} hasMore={catalog.hasMore[kind]}
          busy={grading !== null} navigate={load} />
      </section>}
    </main>
  );
}
