ALTER TABLE "OrderConfirmation" ADD COLUMN "additionalAcceptedAt" TIMESTAMP(3);
-- Cover both owners even for a privileged move of a cart row between carts.
CREATE OR REPLACE FUNCTION twiggy_invalidate_cart_confirmations() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Cart' THEN
    UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP WHERE "userId" = NEW."userId" AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP WHERE "userId" = OLD."userId" AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP WHERE "userId" IN (OLD."userId", NEW."userId") AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL;
  ELSE
    UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP WHERE "userId" = NEW."userId" AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL;
  END IF;
  RETURN NULL;
END $$;
