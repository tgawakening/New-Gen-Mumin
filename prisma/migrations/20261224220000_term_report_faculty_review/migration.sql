CREATE TABLE `TermReportReviewer` (
  `campaignId` VARCHAR(191) NOT NULL,
  `teacherUserId` VARCHAR(191) NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT true,
  `updatedByUserId` VARCHAR(191) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`campaignId`, `teacherUserId`),
  INDEX `TermReportReviewer_teacherUserId_enabled_idx` (`teacherUserId`, `enabled`),
  CONSTRAINT `TermReportReviewer_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `TermEvaluationCampaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `TermReportFacultyReview` (
  `campaignId` VARCHAR(191) NOT NULL,
  `studentId` VARCHAR(191) NOT NULL,
  `teacherUserId` VARCHAR(191) NOT NULL,
  `revision` VARCHAR(64) NOT NULL,
  `decision` VARCHAR(32) NOT NULL,
  `notes` TEXT NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`campaignId`, `studentId`, `teacherUserId`, `revision`),
  INDEX `TermReportFacultyReview_campaignId_teacherUserId_updatedAt_idx` (`campaignId`, `teacherUserId`, `updatedAt`),
  CONSTRAINT `TermReportFacultyReview_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `TermEvaluationCampaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
