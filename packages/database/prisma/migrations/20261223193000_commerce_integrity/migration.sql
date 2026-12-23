ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_coordinates_valid" CHECK (("latitude" IS NULL AND "longitude" IS NULL) OR ("latitude" IS NOT NULL AND "longitude" IS NOT NULL AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180));
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_coordinates_valid" CHECK (("lat" IS NULL AND "lng" IS NULL) OR ("lat" IS NOT NULL AND "lng" IS NOT NULL AND "lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180));
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_price_band_valid" CHECK ("priceBand" BETWEEN 1 AND 4);
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_source_fields_valid" CHECK ("vegType" IN ('veg','egg','nonveg') AND "spiceLevel" BETWEEN 0 AND 5 AND "prepMinutes" > 0 AND "rating" BETWEEN 0 AND 5 AND (NOT "jainFriendly" OR "vegType"='veg'));
UPDATE "Order" SET "subtotalPaise"="totalPaise"-"deliveryFeePaise" WHERE "pricingSnapshot" IS NULL;
ALTER TABLE "Order" ADD CONSTRAINT "Order_breakdown_valid" CHECK ("subtotalPaise">=0 AND "taxPaise">=0 AND "totalPaise"="subtotalPaise"+"taxPaise"+"deliveryFeePaise");
