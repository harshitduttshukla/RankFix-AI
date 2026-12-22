-- AlterTable
ALTER TABLE "GSCConnection" ADD COLUMN     "disconnectedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "GSCProperty" ADD COLUMN     "detachedAt" TIMESTAMP(3),
ALTER COLUMN "websiteId" DROP NOT NULL;

