ALTER TABLE "Order" ADD COLUMN "restaurantId" TEXT, ADD COLUMN "restaurantName" TEXT, ADD COLUMN "restaurantCuisine" TEXT, ADD COLUMN "estimatedDeliveryAt" TIMESTAMP(3);
UPDATE "Order" o SET "restaurantId"=r.id, "restaurantName"=r.name, "restaurantCuisine"=r.cuisine
FROM "Restaurant" r WHERE r.id=(SELECT d."restaurantId" FROM "OrderItem" oi JOIN "Dish" d ON d.id=oi."dishId" WHERE oi."orderId"=o.id ORDER BY oi.id LIMIT 1);
UPDATE "Order" SET "estimatedDeliveryAt"="createdAt" + "etaMinutes" * INTERVAL '1 minute' WHERE "etaMinutes" IS NOT NULL;
CREATE TABLE "FavouriteRestaurant" (
 "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "restaurantId" TEXT NOT NULL REFERENCES "Restaurant"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("userId", "restaurantId")
);
CREATE TABLE "DatasetImportReport" ("id" TEXT PRIMARY KEY, "dataset" TEXT NOT NULL, "status" TEXT NOT NULL, "report" JSONB NOT NULL, "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "finishedAt" TIMESTAMP(3));
CREATE INDEX "DatasetImportReport_startedAt_idx" ON "DatasetImportReport"("startedAt");
CREATE TABLE "McpExecutionLog" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "toolName" TEXT NOT NULL, "status" TEXT NOT NULL, "durationMs" INTEGER NOT NULL DEFAULT 0,
 "errorCode" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "McpExecutionLog_createdAt_idx" ON "McpExecutionLog"("createdAt");
CREATE INDEX "McpExecutionLog_userId_createdAt_idx" ON "McpExecutionLog"("userId", "createdAt");
