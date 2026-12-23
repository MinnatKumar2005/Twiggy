-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'ACCEPTED';

-- AlterTable
ALTER TABLE "Dish" ADD COLUMN     "datasetVersion" TEXT,
ADD COLUMN     "jainFriendly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "prepMinutes" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "rating" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "sourceData" JSONB,
ADD COLUMN     "spiceLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "vegType" TEXT NOT NULL DEFAULT 'veg';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "distanceKm" DOUBLE PRECISION,
ADD COLUMN     "etaMinutes" INTEGER,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "nextTransitionAt" TIMESTAMP(3),
ADD COLUMN     "pricingSnapshot" JSONB,
ADD COLUMN     "simulated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "statusUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "subtotalPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "taxPaise" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "city" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "datasetVersion" TEXT,
ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "isOpen" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "openHours" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "priceBand" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "sourceData" JSONB;

-- AlterTable
ALTER TABLE "UserProfile" ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "OrderStatusEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampleIntent" (
    "id" INTEGER NOT NULL,
    "profile" JSONB NOT NULL,
    "text" TEXT NOT NULL,
    "expect" JSONB NOT NULL,
    "sourceData" JSONB NOT NULL,
    "datasetVersion" TEXT NOT NULL,

    CONSTRAINT "SampleIntent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderStatusEvent_orderId_createdAt_idx" ON "OrderStatusEvent"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "Dish_vegType_jainFriendly_pricePaise_idx" ON "Dish"("vegType", "jainFriendly", "pricePaise");

-- CreateIndex
CREATE INDEX "Order_simulated_nextTransitionAt_idx" ON "Order"("simulated", "nextTransitionAt");

-- CreateIndex
CREATE INDEX "Restaurant_city_active_isOpen_idx" ON "Restaurant"("city", "active", "isOpen");

-- CreateIndex
CREATE INDEX "Restaurant_cuisine_rating_idx" ON "Restaurant"("cuisine", "rating");

-- AddForeignKey
ALTER TABLE "OrderStatusEvent" ADD CONSTRAINT "OrderStatusEvent_orderId_userId_fkey" FOREIGN KEY ("orderId", "userId") REFERENCES "Order"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
