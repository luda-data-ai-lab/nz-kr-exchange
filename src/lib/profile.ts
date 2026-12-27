export const languages = ["ko", "en"] as const;
export const languageLevels = ["beginner", "intermediate", "advanced"] as const;
export const timeZones = ["Pacific/Auckland", "Asia/Seoul"] as const;
export const interestPresets = [
  "food", "music", "sports", "games", "books", "movies", "art", "animals", "science", "culture",
] as const;

export type Language = (typeof languages)[number];
export type LanguageLevel = (typeof languageLevels)[number];
export type ProfileTimeZone = (typeof timeZones)[number];
export type Interest = (typeof interestPresets)[number];

export type ProfileSettings = {
  nativeLanguage: Language;
  learningLanguage: Language;
  languageLevel: LanguageLevel;
  timeZone: ProfileTimeZone;
  interests: Interest[];
};

export type OwnProfile = { nickname: string; avatarPreset: string; settings: ProfileSettings | null };

function wallClock(date: Date, timeZone: ProfileTimeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(date).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
}

export function utcOffsetHours(date: Date, timeZone: ProfileTimeZone) {
  return (wallClock(date, timeZone) - Math.floor(date.getTime() / 60_000) * 60_000) / 3_600_000;
}

export function formatZonedTime(date: Date, timeZone: ProfileTimeZone, locale: Language) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-NZ", {
    timeZone, month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}
