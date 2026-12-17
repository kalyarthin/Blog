-- AlterTable
ALTER TABLE "User" ADD COLUMN "isSeeded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "lastLoginAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "User_role_isSeeded_lastLoginAt_idx" ON "User"("role", "isSeeded", "lastLoginAt");

-- Backfill seeded writer accounts and users with existing sessions
UPDATE "User"
SET "isSeeded" = true
WHERE "email" IN ('sulin@gmail.com', 'kalyarmin@gmail.com', 'maythu@gmail.com', 'nyanhtoo@gmail.com')
  AND "role" = 'USER';

DO $$
BEGIN
  IF to_regclass('"user_sessions"') IS NOT NULL THEN
    UPDATE "User" u
    SET "lastLoginAt" = COALESCE(u."lastLoginAt", NOW())
    WHERE u."role" = 'USER'
      AND EXISTS (
        SELECT 1
        FROM "user_sessions" s
        WHERE (s.sess->>'userId') ~ '^[0-9]+$'
          AND (s.sess->>'userId')::int = u.id
      );
  END IF;
END $$;
