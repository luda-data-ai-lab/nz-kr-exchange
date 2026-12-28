import { digest, hashPassword } from "./credentials";
import type { ExchangeData } from "./exchange-store";
import { defaultSettings } from "./public";

export const demoPassword = "Demo-only-NZKR-2026";
export const demoInvite = "NZKR-MOCK-2026-INVITE";
export const demoTotpSecret = "3132333435363738393031323334353637383930";
export const demoTotpBase32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

const demoAccounts = [
  ["admin_james", "star"],
  ["kiwi_mia", "kiwi"],
  ["kiwi_liam", "wave"],
  ["seoul_jina", "cloud"],
  ["seoul_minho", "star"],
  ["pending_hana", "cloud"],
] as const;

export async function demoData() {
  const passwordHash = await hashPassword(demoPassword);
  const now = new Date();
  const inviteCode = {
    id: "demo-invite", codeHash: digest(demoInvite), label: "Development only",
    groupName: "NZ-KR Demo", maxUses: 100, usedCount: 0, revokedAt: null,
    expiresAt: new Date(now.getTime() + 365 * 86_400_000), createdById: "demo-0", createdAt: now,
  };
  const users = demoAccounts.map(([nickname, avatarPreset], index) => ({
    id: `demo-${index}`, nickname, avatarPreset, passwordHash,
    role: index === 0 ? "ADMIN" as const : "MEMBER" as const,
    status: index === 5 ? "PENDING" as const : "APPROVED" as const,
    tokenVersion: 0, mustChangePassword: false, tempPasswordUsed: false, tempPasswordExpiresAt: null,
    totpSecret: index === 0 ? demoTotpSecret : null, lastTotpStep: null,
    inviteCodeId: index === 0 ? null : inviteCode.id,
    approvedAt: index === 5 ? null : now, approvedById: index === 5 ? null : "demo-0",
    createdAt: now, updatedAt: now,
  }));
  const group = {
    id: "demo-group", name: inviteCode.groupName, description: "",
    createdById: "demo-0", createdAt: now, updatedAt: now,
  };
  const memberships = users.filter(({ role, status }) => role === "MEMBER" && status === "APPROVED")
    .map(({ id }) => ({
      id: `group-${id}`, groupId: group.id, userId: id, assignedById: "demo-0", createdAt: now,
    }));
  const settings = { ...defaultSettings, id: "default", updatedById: null, updatedAt: now };
  const withMetadata = <T>(content: T, sortOrder: number) => ({
    ...content, active: true, sortOrder, updatedById: "demo-0", createdAt: now, updatedAt: now,
  });
  const learning = {
    topics: [
      { id: "topic-ko-nz-food", cadence: "DAILY", titleKo: "좋아하는 간식", titleEn: "Favourite snacks", questionKo: "어떤 간식을 좋아하나요?", questionEn: "What snack do you like?", starterKo: "저는 ___을/를 좋아해요.", starterEn: "I like ___." },
      { id: "topic-ko-nz-weather", cadence: "DAILY", titleKo: "비 오는 날", titleEn: "A rainy day", questionKo: "비 오는 날에 무엇을 하고 싶나요?", questionEn: "What do you like doing on a rainy day?", starterKo: "비 오는 날에는 ___을/를 하고 싶어요.", starterEn: "On a rainy day, I like to ___." },
      { id: "topic-ko-nz-culture", cadence: "WEEKLY", titleKo: "함께 즐기는 놀이", titleEn: "Games we can play together", questionKo: "친구에게 어떤 놀이를 소개하고 싶나요?", questionEn: "What game would you like to share with a friend?", starterKo: "제가 소개하고 싶은 놀이는 ___이에요.", starterEn: "I'd like to share a game called ___." },
      { id: "topic-ko-nz-nature", cadence: "WEEKLY", titleKo: "자연 속 동물", titleEn: "Animals in nature", questionKo: "뉴질랜드나 한국에서 볼 수 있는 동물 중 무엇이 궁금한가요?", questionEn: "Which animal from Aotearoa New Zealand or Korea would you like to learn about?", starterKo: "저는 ___이/가 궁금해요.", starterEn: "I'd like to learn about ___." },
    ].map(withMetadata),
    phrases: [
      { id: "phrase-hello", category: "GREETING", phraseKo: "안녕하세요", phraseEn: "Hello", pronunciationKo: "an-nyeong-ha-se-yo", pronunciationEn: "헬로", exampleKo: "안녕하세요! 만나서 반가워요.", exampleEn: "Hello! Nice to meet you." },
      { id: "phrase-repeat", category: "SCHOOL", phraseKo: "다시 말해 주세요", phraseEn: "Please say that again", pronunciationKo: "da-si mal-hae ju-se-yo", pronunciationEn: "플리즈 세이 댓 어겐", exampleKo: "천천히 다시 말해 주세요.", exampleEn: "Please say that again slowly." },
      { id: "phrase-great", category: "ENCOURAGEMENT", phraseKo: "잘했어요", phraseEn: "Well done", pronunciationKo: "jal-hae-sseo-yo", pronunciationEn: "웰 던", exampleKo: "발음 연습을 잘했어요!", exampleEn: "Well done with your pronunciation practice!" },
    ].map(withMetadata),
    quizzes: [
      { id: "quiz-thanks", promptKo: "‘고마워요’와 같은 뜻의 표현은 무엇인가요?", promptEn: "Which phrase means ‘고마워요’?", choices: ["Good morning","Thank you","See you later"], correctIndex: 1, explanationKo: "‘고마워요’는 도움이나 친절에 감사를 전할 때 쓰는 말이에요.", explanationEn: "‘고마워요’ is a polite way to thank someone for help or kindness." },
      { id: "quiz-kiwi", promptKo: "새를 뜻하는 영어 단어는 무엇인가요?", promptEn: "Which English word means ‘새’?", choices: ["Fish","Tree","Bird"], correctIndex: 2, explanationKo: "‘Bird’는 ‘새’라는 뜻이에요. 키위는 뉴질랜드에 사는 새예요.", explanationEn: "‘Bird’ means ‘새’. The kiwi is a bird from Aotearoa New Zealand." },
    ].map(withMetadata),
  };
  const exchange: ExchangeData = {
    voiceClips: [],
    threads: [{ id: "demo-thread", groupId: group.id, authorId: "demo-1", title: "주말에 무엇을 했나요?",
      createdAt: now, updatedAt: now }],
    messages: [{ id: "demo-message", threadId: "demo-thread", authorId: "demo-1",
      body: "I read a book this weekend. What did you do?", createdAt: now }],
    entries: [{ id: "demo-diary", groupId: group.id, authorId: "demo-3", language: "en", title: "A rainy day",
      body: "Today I walk in the rain. It was fun!", createdAt: now, updatedAt: now }],
    notes: [{ id: "demo-diary-note", entryId: "demo-diary", authorId: "demo-1", kind: "CORRECTION",
      body: "For an event that already happened, try the past tense.", originalExcerpt: "I walk in the rain",
      suggestedText: "I walked in the rain", createdAt: now }],
  };
  return { inviteCode, users, group, memberships, settings, learning, exchange };
}
