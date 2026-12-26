ALTER TABLE "BearerToken" ADD COLUMN "restrictions" JSONB;
ALTER TABLE "Conversation" ADD COLUMN "agentState" JSONB NOT NULL DEFAULT '{}', ADD COLUMN "activeTurnId" TEXT, ADD COLUMN "activeUntil" TIMESTAMP(3);
