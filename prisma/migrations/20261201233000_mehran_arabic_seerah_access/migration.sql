-- Preserve existing assignments and add the two requested programmes to the existing teacher.
INSERT INTO `TeacherProgram` (`id`, `teacherId`, `programId`, `createdAt`)
SELECT UUID(), t.`id`, p.`id`, CURRENT_TIMESTAMP(3)
FROM `TeacherProfile` t
JOIN `User` u ON u.`id` = t.`userId`
CROSS JOIN `Program` p
WHERE u.`email` = 'mehranraziq@gmail.com' AND u.`role` = 'TEACHER'
  AND p.`slug` IN ('arabic', 'seerah')
  AND NOT EXISTS (SELECT 1 FROM `TeacherProgram` a WHERE a.`teacherId` = t.`id` AND a.`programId` = p.`id`);
