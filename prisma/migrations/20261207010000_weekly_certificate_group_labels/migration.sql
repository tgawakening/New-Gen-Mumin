ALTER TABLE `RecognitionAward` ADD COLUMN `groupName` VARCHAR(191) NULL;

-- Correct existing shared weekly titles without changing recipients or point credits.
UPDATE `RecognitionAward`
SET `title` = 'Mumins of the Week'
WHERE `badgeKey` = 'MUMIN_OF_WEEK'
  AND (`secondStudentId` IS NOT NULL OR EXISTS (
    SELECT 1 FROM `RecognitionAwardRecipient` recipient WHERE recipient.`awardId` = `RecognitionAward`.`id`
  ));
