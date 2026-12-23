CREATE TABLE `TermReportPreparation` (
    `campaignId` VARCHAR(191) NOT NULL,
    `studentId` VARCHAR(191) NOT NULL,
    `scope` JSON NOT NULL,
    `arabicTeacherId` VARCHAR(191) NULL,
    `arabicLevel` VARCHAR(191) NULL,
    `excluded` BOOLEAN NOT NULL DEFAULT false,
    `updatedByUserId` VARCHAR(191) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`campaignId`, `studentId`),
    CONSTRAINT `TermReportPreparation_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `TermEvaluationCampaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `TermReportSettings` (
    `campaignId` VARCHAR(191) NOT NULL,
    `quizKeys` JSON NOT NULL,
    `updatedByUserId` VARCHAR(191) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`campaignId`),
    CONSTRAINT `TermReportSettings_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `TermEvaluationCampaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `TermEvaluationHistoricalAssignment` (
    `campaignId` VARCHAR(191) NOT NULL,
    `studentId` VARCHAR(191) NOT NULL,
    `department` VARCHAR(191) NOT NULL,
    `teacherId` VARCHAR(191) NOT NULL,
    `programId` VARCHAR(191) NOT NULL,
    `createdByUserId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`campaignId`, `studentId`, `department`),
    INDEX `TermEvaluationHistoricalAssignment_campaignId_teacherId_idx` (`campaignId`, `teacherId`),
    CONSTRAINT `TermEvaluationHistoricalAssignment_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `TermEvaluationCampaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `TermReportDocument` (
    `campaignId` VARCHAR(191) NOT NULL,
    `packKey` VARCHAR(191) NOT NULL,
    `fileName` VARCHAR(191) NOT NULL,
    `contents` LONGBLOB NOT NULL,
    `sha256` VARCHAR(191) NOT NULL,
    `pageCount` INTEGER NOT NULL,
    `updatedByUserId` VARCHAR(191) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`campaignId`, `packKey`),
    CONSTRAINT `TermReportDocument_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `TermEvaluationCampaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
