CREATE TABLE `RecognitionAwardRecipient` (
  `awardId` VARCHAR(191) NOT NULL,
  `studentId` VARCHAR(191) NOT NULL,
  PRIMARY KEY (`awardId`, `studentId`),
  INDEX `RecognitionAwardRecipient_studentId_idx` (`studentId`),
  CONSTRAINT `RecognitionAwardRecipient_awardId_fkey` FOREIGN KEY (`awardId`) REFERENCES `RecognitionAward` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `RecognitionAwardRecipient_studentId_fkey` FOREIGN KEY (`studentId`) REFERENCES `StudentProfile` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
