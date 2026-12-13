ALTER TABLE `ParentRecognitionAward`
  DROP FOREIGN KEY `ParentRecognitionAward_parentId_fkey`,
  MODIFY `parentId` VARCHAR(191) NULL,
  ADD COLUMN `teacherId` VARCHAR(191) NULL,
  ADD UNIQUE INDEX `ParentRecognition_teacher_badge_source_key` (`teacherId`, `badgeKey`, `sourceId`),
  ADD CONSTRAINT `ParentRecognitionAward_teacherId_fkey` FOREIGN KEY (`teacherId`) REFERENCES `TeacherProfile` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `ParentRecognitionAward`
  ADD CONSTRAINT `ParentRecognitionAward_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `ParentProfile` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;
