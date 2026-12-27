CREATE TABLE "Profile" (
    "userId" TEXT NOT NULL,
    "nativeLanguage" TEXT NOT NULL,
    "learningLanguage" TEXT NOT NULL,
    "languageLevel" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Profile_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "Profile_languages" CHECK (
        "nativeLanguage" IN ('ko', 'en') AND "learningLanguage" IN ('ko', 'en') AND "nativeLanguage" <> "learningLanguage"
    ),
    CONSTRAINT "Profile_level" CHECK ("languageLevel" IN ('beginner', 'intermediate', 'advanced')),
    CONSTRAINT "Profile_timeZone" CHECK ("timeZone" IN ('Pacific/Auckland', 'Asia/Seoul')),
    CONSTRAINT "Profile_interests" CHECK ("interests" <@ ARRAY[
        'food', 'music', 'sports', 'games', 'books', 'movies', 'art', 'animals', 'science', 'culture'
    ]::TEXT[])
);

ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
