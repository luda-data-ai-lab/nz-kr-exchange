CREATE TABLE "VoiceClip" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "audioData" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VoiceClip_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "VoiceClip_durationSec_check" CHECK ("durationSec" BETWEEN 1 AND 30),
    CONSTRAINT "VoiceClip_byteSize_check" CHECK ("byteSize" BETWEEN 1 AND 1048576 AND "byteSize" = octet_length("audioData")),
    CONSTRAINT "VoiceClip_mimeType_check" CHECK ("mimeType" IN ('audio/webm', 'audio/ogg', 'audio/wav', 'audio/mp4')),
    CONSTRAINT "VoiceClip_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "VoiceClip_messageId_key" ON "VoiceClip"("messageId");

ALTER TABLE "SafetyReport"
    ADD COLUMN "evidenceAudio" BYTEA,
    ADD COLUMN "evidenceAudioMime" TEXT;
