export const safetyCategories = ["url", "phone", "email", "messenger_id", "blocked_keyword"] as const;
export type SafetyCategory = (typeof safetyCategories)[number];

export type SafetyContext = "signup_nickname" | "safety_check" | "learning_topic" | "learning_phrase" | "learning_quiz" |
  "message" | "diary" | "comment" | "quiz";
export const safetyFlagStatuses = ["OPEN", "REVIEWED", "DISMISSED"] as const;
export const safetyFlagFilters = ["open", "escalated", "reviewed", "dismissed", "all"] as const;
export const safetyReviewStatuses = ["REVIEWED", "DISMISSED"] as const;
export const safetyReviewReasons = ["POLICY_VIOLATION", "FALSE_POSITIVE", "NO_ACTION_NEEDED"] as const;
export type SafetyReviewStatus = (typeof safetyReviewStatuses)[number];
export type SafetyReviewReason = (typeof safetyReviewReasons)[number];

export type SafetyCounts = { openCount: number; escalatedCount: number };
export type SafetyFlagFilter = (typeof safetyFlagFilters)[number];
export type SafetyFlagPage = SafetyCounts & {
  flags: SafetyFlagEntry[];
  filter: SafetyFlagFilter;
  offset: number;
  limit: number;
  total: number;
  hasMore: boolean;
};
export type SafetyFlagEntry = {
  id: string;
  context: SafetyContext;
  categories: SafetyCategory[];
  contentLength: number;
  attemptCount: number;
  escalated: boolean;
  status: (typeof safetyFlagStatuses)[number];
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: SafetyReviewReason | null;
  user: { nickname: string; avatarPreset: string } | null;
};

const separators = /[\s\p{P}\p{S}]+/gu;
const collapse = (value: string) => value.replace(separators, "");
const normalize = (value: string) => value.normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "");
const obfuscated = (value: string) => [...value].join("[\\s._/·•-]*");

const scheme = new RegExp(`(?:${obfuscated("http")}(?:[\\s._/·•-]*s)?\\s*:\\s*/\\s*/|${obfuscated("www")}\\s*\\.)`, "u");
const tlds = "com net org kr nz io gg tv xyz ly gl app dev edu gov info biz online site uk au ca jp me to us".split(" ");
const anyCase = (value: string) => [...value].map((char) => `[${char}${char.toUpperCase()}]`).join("");
const label = String.raw`[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?`;
const domainTld = tlds.map(anyCase).join("|");
const afterSpaceTld = tlds.join("|");
const domain = String.raw`${label}(?:\s*\.\s*${label}){0,7}(?:(?:\s+\.\s*|\.)(?:${domainTld})|\.\s+(?:${afterSpaceTld}))(?![a-zA-Z0-9_-])`;
const bareDomain = new RegExp(`(?<![a-zA-Z0-9_-])${domain}`, "u");
const email = new RegExp(String.raw`[\p{L}\p{N}._%+-]\s*@\s*[\p{L}\p{N}-]{1,63}(?:\s*\.\s*[\p{L}\p{N}-]{1,63}){0,7}\s*\.\s*\p{L}{2,24}(?![\p{L}\p{N}_-])`, "u");
const handle = /(?<![\p{L}\p{N}._%+-])@[\p{L}\p{N}_][\p{L}\p{N}_.-]{1,31}/u;
const phoneCandidate = /(?:\+[ \t]*)?\d(?:[ \t()._\-·•/]*\d)*/gu;
const year = String.raw`(?:19|20)\d{2}`;
const month = "(?:0[1-9]|1[0-2])";
const monthDay = String.raw`(?:0[1-9]|[12]\d|3[01])`;
const dot = String.raw`\.[ \t]*`;
const calendarDate = new RegExp(
  String.raw`^(?:${year}([/-])${month}\1${monthDay}|${monthDay}([/-])${month}\2${year}|${year}${dot}${month}${dot}${monthDay}|${monthDay}${dot}${month}${dot}${year})$`,
  "u",
);
const messengerEnglish = "kakaotalk kakao instagram insta discord snapchat telegram tiktok facebook twitter whatsapp wechat openchat lineid".split(" ");
const messenger = new RegExp(`(?<![a-z0-9])(?:${messengerEnglish.map(obfuscated).join("|")})(?![a-z0-9])`, "u");
const messengerKorean = ["카카오톡", "카톡", "인스타", "디스코드", "스냅챗", "텔레그램", "틱톡", "페이스북", "트위터", "위챗", "오픈채팅", "라인아이디"];

export function checkSafety(text: string, blockedKeywords: readonly string[] = []): {
  allowed: boolean; categories: SafetyCategory[]; matchedRules: string[];
} {
  const canonical = normalize(text);
  const normalized = canonical.toLowerCase();
  const compact = collapse(normalized);
  const categories: SafetyCategory[] = [];
  const matchedRules: string[] = [];
  const match = (category: SafetyCategory, rule: string) => {
    if (!categories.includes(category)) categories.push(category);
    matchedRules.push(rule);
  };

  if (scheme.test(normalized)) match("url", "url_prefix");
  if (bareDomain.test(canonical)) match("url", "domain");
  if (Array.from(normalized.matchAll(phoneCandidate)).some(([value]) => {
    const digits = value.replace(/\D/gu, "").length;
    return digits >= 7 && digits <= 15 && !calendarDate.test(value);
  })) match("phone", "phone_number");
  if (email.test(normalized)) match("email", "email_address");
  if (handle.test(normalized)) match("messenger_id", "social_handle");
  if (messenger.test(normalized) || messengerKorean.some((keyword) => compact.includes(keyword))) {
    match("messenger_id", "messenger_keyword");
  }
  if (blockedKeywords.some((keyword) => {
    const value = normalize(keyword).toLowerCase().trim();
    if (!value) return false;
    const collapsed = collapse(value);
    return collapsed ? compact.includes(collapsed) : normalized.includes(value);
  })) match("blocked_keyword", "configured_keyword");
  return { allowed: categories.length === 0, categories, matchedRules };
}
