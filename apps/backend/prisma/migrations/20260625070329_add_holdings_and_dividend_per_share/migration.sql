-- CreateEnum
CREATE TYPE "HoldingStatus" AS ENUM ('ACTIVE', 'SOLD');

-- AlterTable
ALTER TABLE "StockDailyMetric" ADD COLUMN     "dividendPerShare" DECIMAL(12,4);

-- CreateTable
CREATE TABLE "HoldingLot" (
    "id" SERIAL NOT NULL,
    "market" "Market" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shares" INTEGER NOT NULL,
    "buyPrice" DECIMAL(12,4) NOT NULL,
    "buyDate" DATE NOT NULL,
    "status" "HoldingStatus" NOT NULL DEFAULT 'ACTIVE',
    "sellPrice" DECIMAL(12,4),
    "sellDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HoldingLot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HoldingLot_market_code_status_idx" ON "HoldingLot"("market", "code", "status");
