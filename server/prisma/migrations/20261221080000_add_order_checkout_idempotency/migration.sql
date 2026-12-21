ALTER TABLE "Order"
    ADD COLUMN "idempotencyKey" UUID,
    ADD COLUMN "requestHash" CHAR(64);

CREATE UNIQUE INDEX "Order_userId_idempotencyKey_key"
    ON "Order"("userId", "idempotencyKey");
