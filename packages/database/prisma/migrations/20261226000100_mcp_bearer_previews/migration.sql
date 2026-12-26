ALTER TABLE "User" ADD COLUMN "passwordLoginEnabled" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "BearerToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BearerToken_expiry_check" CHECK ("expiresAt" > "createdAt")
);
CREATE UNIQUE INDEX "BearerToken_tokenHash_key" ON "BearerToken"("tokenHash");
CREATE INDEX "BearerToken_userId_idx" ON "BearerToken"("userId");
CREATE INDEX "BearerToken_expiresAt_idx" ON "BearerToken"("expiresAt");
CREATE TABLE "OrderPreview" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "cartVersion" INTEGER NOT NULL,
  "quoteToken" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "OrderPreview_userId_idx" ON "OrderPreview"("userId");
