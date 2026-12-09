-- AlterTable
ALTER TABLE "User" ADD COLUMN     "bio" TEXT,
ADD COLUMN     "coverUrl" TEXT,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "education" TEXT,
ADD COLUMN     "hometown" TEXT,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "website" TEXT,
ADD COLUMN     "work" TEXT;
