-- AlterEnum
ALTER TYPE "SalesPrivilege" ADD VALUE 'MANAGER';

-- AlterTable
ALTER TABLE "users" ADD COLUMN "managerId" TEXT;

-- CreateIndex
CREATE INDEX "users_managerId_role_active_isDeleted_idx" ON "users"("managerId", "role", "active", "isDeleted");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
