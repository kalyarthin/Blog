-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "visibility" TEXT NOT NULL DEFAULT 'PUBLIC';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "introVisibility" TEXT NOT NULL DEFAULT 'PUBLIC',
ADD COLUMN     "relationship" TEXT;
