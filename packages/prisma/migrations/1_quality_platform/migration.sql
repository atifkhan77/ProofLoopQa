-- CreateEnum
CREATE TYPE "VerificationMethod" AS ENUM ('DNS_TXT', 'WELL_KNOWN');

-- CreateEnum
CREATE TYPE "DomainVerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PentestProfile" AS ENUM ('BASELINE_PASSIVE', 'FULL_ACTIVE', 'API_OPENAPI');

-- CreateEnum
CREATE TYPE "PentestScanStatus" AS ENUM ('QUEUED', 'CRAWLING', 'SCANNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PentestSeverity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO');

-- CreateEnum
CREATE TYPE "PentestConfidence" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('OPEN', 'FALSE_POSITIVE', 'ACCEPTED_RISK', 'FIXED');

-- CreateEnum
CREATE TYPE "WstgSource" AS ENUM ('AUTOMATED', 'MANUAL_REQUIRED');

-- CreateEnum
CREATE TYPE "WstgStatus" AS ENUM ('NOT_TESTED', 'PASS', 'FAIL', 'N_A');

-- DropForeignKey
ALTER TABLE "Defect" DROP CONSTRAINT "Defect_reporterId_fkey";

-- DropIndex
DROP INDEX "Integration_projectId_idx";

-- DropIndex
DROP INDEX "TestCycle_projectId_idx";

-- DropIndex
DROP INDEX "TestExecution_testCycleId_idx";

-- DropIndex
DROP INDEX "QualityGateConfig_projectId_idx";

-- AlterTable
ALTER TABLE "Requirement" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "Risk" ADD COLUMN     "residualImpact" INTEGER,
ADD COLUMN     "residualProbability" INTEGER,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "TestCase" ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Defect" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "jiraStatus" TEXT,
ADD COLUMN     "jiraSyncedAt" TIMESTAMP(3),
ADD COLUMN     "rootCauseAnalysis" JSONB;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "organizationId" TEXT,
ADD COLUMN     "projectId" TEXT;

-- AlterTable
ALTER TABLE "AutomationExecution" ADD COLUMN     "rootCauseAnalysis" JSONB;

-- AlterTable
ALTER TABLE "ApiExecution" ADD COLUMN     "assertionResults" JSONB,
ADD COLUMN     "collectionRunId" TEXT,
ADD COLUMN     "responseHeaders" JSONB;

-- AlterTable
ALTER TABLE "QualityGateConfig" ADD COLUMN     "minPassRate" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minRequirementCoverage" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "VerifiedDomain" (
    "id" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "verificationToken" TEXT NOT NULL,
    "method" "VerificationMethod" NOT NULL,
    "status" "DomainVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "projectId" TEXT NOT NULL,

    CONSTRAINT "VerifiedDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PentestScan" (
    "id" TEXT NOT NULL,
    "profile" "PentestProfile" NOT NULL,
    "status" "PentestScanStatus" NOT NULL DEFAULT 'QUEUED',
    "failureReason" TEXT,
    "openApiSpecUrl" TEXT,
    "authConfig" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "summaryJson" JSONB,
    "reportPath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "projectId" TEXT NOT NULL,
    "verifiedDomainId" TEXT NOT NULL,
    "environmentId" TEXT,
    "requestedById" TEXT NOT NULL,

    CONSTRAINT "PentestScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PentestFinding" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" "PentestSeverity" NOT NULL,
    "confidence" "PentestConfidence" NOT NULL,
    "cweId" TEXT,
    "wstgId" TEXT,
    "affectedUrl" TEXT NOT NULL,
    "httpMethod" TEXT NOT NULL,
    "parameter" TEXT,
    "evidence" TEXT,
    "rawRequest" TEXT,
    "rawResponse" TEXT,
    "remediation" TEXT NOT NULL,
    "status" "FindingStatus" NOT NULL DEFAULT 'OPEN',
    "fingerprint" TEXT NOT NULL,
    "scanId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "linkedDefectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PentestFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WstgChecklistItem" (
    "id" TEXT NOT NULL,
    "wstgId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source" "WstgSource" NOT NULL DEFAULT 'MANUAL_REQUIRED',
    "status" "WstgStatus" NOT NULL DEFAULT 'NOT_TESTED',
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3),
    "scanId" TEXT NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "WstgChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityGateEvaluation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "releaseName" TEXT,
    "status" TEXT NOT NULL,
    "blockingReasons" JSONB NOT NULL,
    "metrics" JSONB NOT NULL,
    "config" JSONB NOT NULL,
    "evaluatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityGateEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DefectComment" (
    "id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "defectId" TEXT NOT NULL,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DefectComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiCollectionRun" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "passedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "collectionId" TEXT NOT NULL,
    "environmentId" TEXT,
    "triggeredById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ApiCollectionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatabaseCheck" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "query" TEXT NOT NULL,
    "expectation" TEXT NOT NULL,
    "expected" TEXT,
    "environmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DatabaseCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatabaseCheckRun" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT,
    "durationMs" INTEGER NOT NULL,
    "checkId" TEXT NOT NULL,
    "executedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DatabaseCheckRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "organizationId" TEXT NOT NULL,
    "invitedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiToken" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerifiedDomain_projectId_status_idx" ON "VerifiedDomain"("projectId", "status");

-- CreateIndex
CREATE INDEX "VerifiedDomain_expiresAt_idx" ON "VerifiedDomain"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "VerifiedDomain_projectId_hostname_key" ON "VerifiedDomain"("projectId", "hostname");

-- CreateIndex
CREATE INDEX "PentestScan_projectId_status_idx" ON "PentestScan"("projectId", "status");

-- CreateIndex
CREATE INDEX "PentestScan_verifiedDomainId_idx" ON "PentestScan"("verifiedDomainId");

-- CreateIndex
CREATE INDEX "PentestScan_requestedById_idx" ON "PentestScan"("requestedById");

-- CreateIndex
CREATE UNIQUE INDEX "PentestFinding_linkedDefectId_key" ON "PentestFinding"("linkedDefectId");

-- CreateIndex
CREATE INDEX "PentestFinding_scanId_severity_idx" ON "PentestFinding"("scanId", "severity");

-- CreateIndex
CREATE INDEX "PentestFinding_projectId_status_idx" ON "PentestFinding"("projectId", "status");

-- CreateIndex
CREATE INDEX "PentestFinding_fingerprint_idx" ON "PentestFinding"("fingerprint");

-- CreateIndex
CREATE INDEX "WstgChecklistItem_scanId_category_idx" ON "WstgChecklistItem"("scanId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "WstgChecklistItem_scanId_wstgId_key" ON "WstgChecklistItem"("scanId", "wstgId");

-- CreateIndex
CREATE INDEX "QualityGateEvaluation_projectId_createdAt_idx" ON "QualityGateEvaluation"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "QualityGateEvaluation_evaluatedById_idx" ON "QualityGateEvaluation"("evaluatedById");

-- CreateIndex
CREATE INDEX "DefectComment_defectId_createdAt_idx" ON "DefectComment"("defectId", "createdAt");

-- CreateIndex
CREATE INDEX "DefectComment_authorId_idx" ON "DefectComment"("authorId");

-- CreateIndex
CREATE INDEX "ApiCollectionRun_collectionId_startedAt_idx" ON "ApiCollectionRun"("collectionId", "startedAt");

-- CreateIndex
CREATE INDEX "ApiCollectionRun_environmentId_idx" ON "ApiCollectionRun"("environmentId");

-- CreateIndex
CREATE INDEX "ApiCollectionRun_triggeredById_idx" ON "ApiCollectionRun"("triggeredById");

-- CreateIndex
CREATE UNIQUE INDEX "DatabaseCheck_environmentId_name_key" ON "DatabaseCheck"("environmentId", "name");

-- CreateIndex
CREATE INDEX "DatabaseCheckRun_checkId_createdAt_idx" ON "DatabaseCheckRun"("checkId", "createdAt");

-- CreateIndex
CREATE INDEX "DatabaseCheckRun_executedById_idx" ON "DatabaseCheckRun"("executedById");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_organizationId_createdAt_idx" ON "Invitation"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Invitation_email_idx" ON "Invitation"("email");

-- CreateIndex
CREATE INDEX "Invitation_invitedById_idx" ON "Invitation"("invitedById");

-- CreateIndex
CREATE UNIQUE INDEX "ApiToken_tokenHash_key" ON "ApiToken"("tokenHash");

-- CreateIndex
CREATE INDEX "ApiToken_organizationId_idx" ON "ApiToken"("organizationId");

-- CreateIndex
CREATE INDEX "ApiToken_userId_idx" ON "ApiToken"("userId");

-- CreateIndex
CREATE INDEX "User_organizationId_deletedAt_idx" ON "User"("organizationId", "deletedAt");

-- CreateIndex
CREATE INDEX "TestCase_projectId_automationStatus_idx" ON "TestCase"("projectId", "automationStatus");

-- CreateIndex
CREATE INDEX "Defect_testCaseId_status_idx" ON "Defect"("testCaseId", "status");

-- CreateIndex
CREATE INDEX "Defect_projectId_status_createdAt_idx" ON "Defect"("projectId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_createdAt_idx" ON "AuditLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_projectId_createdAt_idx" ON "AuditLog"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AutomationExecution_status_idx" ON "AutomationExecution"("status");

-- CreateIndex
CREATE INDEX "AutomationExecution_automationProjectId_createdAt_idx" ON "AutomationExecution"("automationProjectId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ApiExecution_requestId_createdAt_idx" ON "ApiExecution"("requestId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ApiExecution_collectionRunId_idx" ON "ApiExecution"("collectionRunId");

-- AddForeignKey
ALTER TABLE "Defect" ADD CONSTRAINT "Defect_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiExecution" ADD CONSTRAINT "ApiExecution_collectionRunId_fkey" FOREIGN KEY ("collectionRunId") REFERENCES "ApiCollectionRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerifiedDomain" ADD CONSTRAINT "VerifiedDomain_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PentestScan" ADD CONSTRAINT "PentestScan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PentestScan" ADD CONSTRAINT "PentestScan_verifiedDomainId_fkey" FOREIGN KEY ("verifiedDomainId") REFERENCES "VerifiedDomain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PentestScan" ADD CONSTRAINT "PentestScan_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "ProjectEnvironment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PentestScan" ADD CONSTRAINT "PentestScan_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PentestFinding" ADD CONSTRAINT "PentestFinding_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "PentestScan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PentestFinding" ADD CONSTRAINT "PentestFinding_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PentestFinding" ADD CONSTRAINT "PentestFinding_linkedDefectId_fkey" FOREIGN KEY ("linkedDefectId") REFERENCES "Defect"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WstgChecklistItem" ADD CONSTRAINT "WstgChecklistItem_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "PentestScan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WstgChecklistItem" ADD CONSTRAINT "WstgChecklistItem_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityGateEvaluation" ADD CONSTRAINT "QualityGateEvaluation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityGateEvaluation" ADD CONSTRAINT "QualityGateEvaluation_evaluatedById_fkey" FOREIGN KEY ("evaluatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectComment" ADD CONSTRAINT "DefectComment_defectId_fkey" FOREIGN KEY ("defectId") REFERENCES "Defect"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefectComment" ADD CONSTRAINT "DefectComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiCollectionRun" ADD CONSTRAINT "ApiCollectionRun_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "ApiCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiCollectionRun" ADD CONSTRAINT "ApiCollectionRun_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "ProjectEnvironment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiCollectionRun" ADD CONSTRAINT "ApiCollectionRun_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DatabaseCheck" ADD CONSTRAINT "DatabaseCheck_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "ProjectEnvironment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DatabaseCheckRun" ADD CONSTRAINT "DatabaseCheckRun_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "DatabaseCheck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DatabaseCheckRun" ADD CONSTRAINT "DatabaseCheckRun_executedById_fkey" FOREIGN KEY ("executedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

