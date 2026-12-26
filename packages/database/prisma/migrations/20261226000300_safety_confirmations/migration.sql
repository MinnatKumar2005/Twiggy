ALTER TABLE "Dish" ADD COLUMN "allergenInfoKnown" BOOLEAN NOT NULL DEFAULT false;
-- An explicitly supplied empty array is known; absent/null information is unknown.
UPDATE "Dish" SET "allergenInfoKnown" = true WHERE jsonb_typeof("sourceData"->'allergens') = 'array';
ALTER TABLE "OrderPreview" ADD COLUMN "totalPaise" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "snapshot" JSONB NOT NULL DEFAULT '{}',
 ADD COLUMN "consumedAt" TIMESTAMP(3), ADD COLUMN "invalidatedAt" TIMESTAMP(3),
 ADD COLUMN "requiresAdditionalConfirmation" BOOLEAN NOT NULL DEFAULT false;
-- Previous previews were not secure checkout credentials.
UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP;
ALTER TABLE "Order" ADD COLUMN "sourceConfirmationId" TEXT;
CREATE UNIQUE INDEX "Order_sourceConfirmationId_key" ON "Order"("sourceConfirmationId");
ALTER TABLE "Order" ADD CONSTRAINT "Order_sourceConfirmationId_fkey" FOREIGN KEY ("sourceConfirmationId") REFERENCES "OrderPreview"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE FUNCTION twiggy_invalidate_cart_confirmations() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Cart' THEN
    UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP WHERE "userId" = NEW."userId" AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP WHERE "userId" = OLD."userId" AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL;
  ELSE
    UPDATE "OrderPreview" SET "invalidatedAt" = CURRENT_TIMESTAMP WHERE "userId" = NEW."userId" AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER cart_confirmation_invalidation AFTER UPDATE OF "version" ON "Cart" FOR EACH ROW EXECUTE FUNCTION twiggy_invalidate_cart_confirmations();
CREATE TRIGGER cart_item_confirmation_invalidation AFTER INSERT OR UPDATE OR DELETE ON "CartItem" FOR EACH ROW EXECUTE FUNCTION twiggy_invalidate_cart_confirmations();
