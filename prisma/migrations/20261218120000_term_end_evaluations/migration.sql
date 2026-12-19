-- CreateTable
CREATE TABLE `TermEvaluationCampaign` (
    `id` VARCHAR(191) NOT NULL,
    `termId` VARCHAR(191) NOT NULL,
    `deadline` DATETIME(3) NOT NULL,
    `status` ENUM('DRAFT', 'OPEN', 'CLOSED') NOT NULL DEFAULT 'DRAFT',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `TermEvaluationCampaign_termId_key`(`termId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TermEvaluation` (
    `id` VARCHAR(191) NOT NULL,
    `campaignId` VARCHAR(191) NOT NULL,
    `teacherId` VARCHAR(191) NOT NULL,
    `studentId` VARCHAR(191) NOT NULL,
    `programId` VARCHAR(191) NOT NULL,
    `status` ENUM('DRAFT', 'SUBMITTED', 'WITHDRAWN') NOT NULL DEFAULT 'DRAFT',
    `answers` JSON NOT NULL,
    `working` JSON NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `reopened` BOOLEAN NOT NULL DEFAULT false,
    `submittedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `TermEvaluation_campaignId_studentId_idx`(`campaignId`, `studentId`),
    UNIQUE INDEX `TermEvaluation_assignment_key`(`campaignId`, `teacherId`, `studentId`, `programId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `TermEvaluationRevision` (
    `id` VARCHAR(191) NOT NULL,
    `evaluationId` VARCHAR(191) NOT NULL,
    `actorUserId` VARCHAR(191) NOT NULL,
    `action` VARCHAR(191) NOT NULL,
    `snapshot` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `TermEvaluationRevision_evaluationId_createdAt_idx`(`evaluationId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `TermEvaluationCampaign` ADD CONSTRAINT `TermEvaluationCampaign_termId_fkey` FOREIGN KEY (`termId`) REFERENCES `AcademicTerm`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TermEvaluation` ADD CONSTRAINT `TermEvaluation_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `TermEvaluationCampaign`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `TermEvaluationRevision` ADD CONSTRAINT `TermEvaluationRevision_evaluationId_fkey` FOREIGN KEY (`evaluationId`) REFERENCES `TermEvaluation`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
