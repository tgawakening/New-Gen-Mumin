export const HOMEWORK_MAX_FILES = 10;
export const HOMEWORK_MAX_FILE_BYTES = 20 * 1024 * 1024;
export const HOMEWORK_MAX_BATCH_BYTES = 40 * 1024 * 1024;
export const HOMEWORK_FILE_ACCEPT = 'image/*,audio/*,video/*,.pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf,.odt,.ods,.odp';
export class HomeworkInputError extends Error {
}
export function validateHomeworkFiles(files: Array<{
    name: string;
    size: number;
}>) {
    if (files.length > HOMEWORK_MAX_FILES)
        throw new HomeworkInputError('Choose up to 10 files at a time.');
    if (files.some(file => !file.size || file.size > HOMEWORK_MAX_FILE_BYTES))
        throw new HomeworkInputError('Each homework file must be 20 MB or smaller. Use a shared resource link for larger files.');
    if (files.reduce((sum, file) => sum + file.size, 0) > HOMEWORK_MAX_BATCH_BYTES)
        throw new HomeworkInputError('Keep each batch within 40 MB. Add further files in another update.');
}
export function isHomeworkRedirect(error: unknown) {
    return typeof error === 'object' && error !== null && 'digest' in error && typeof error.digest === 'string' && error.digest.startsWith('NEXT_REDIRECT;');
}
export type HomeworkActionResult = {
    error: string;
} | void;
