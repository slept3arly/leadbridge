CREATE TYPE "InterestType_new" AS ENUM ('NOT_INTERESTED', 'DETAIL_SHARED', 'POSITIVE');

ALTER TABLE "ActivityEntry"
  ALTER COLUMN "interest" TYPE "InterestType_new"
  USING (
    CASE "interest"::text
      WHEN 'INTERESTED' THEN 'POSITIVE'
      ELSE "interest"::text
    END
  )::"InterestType_new";

ALTER TYPE "InterestType" RENAME TO "InterestType_old";
ALTER TYPE "InterestType_new" RENAME TO "InterestType";
DROP TYPE "InterestType_old";
