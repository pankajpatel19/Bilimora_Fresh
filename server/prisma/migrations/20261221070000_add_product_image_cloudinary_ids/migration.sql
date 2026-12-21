ALTER TYPE "ProductUnit" ADD VALUE 'BUNCH';

ALTER TABLE "ProductImage"
    ADD COLUMN "publicId" VARCHAR(255);

CREATE UNIQUE INDEX "ProductImage_publicId_key"
    ON "ProductImage"("publicId");
