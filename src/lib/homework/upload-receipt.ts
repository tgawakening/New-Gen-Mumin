import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { HomeworkInputError, validateHomeworkFiles } from "./upload-policy";
export type HomeworkUploadScope = {
    userId: string;
    kind: 'student' | 'teacher';
    programId: string;
    studentId?: string;
    assignmentId?: string;
    draftId?: string;
    taskId?: string;
};
export type UploadedHomeworkFile = {
    id: string;
    name: string;
    url: string;
    mimeType: string | null;
    size: number;
};
function secret() { const key = process.env.AUTH_SESSION_SECRET; if (!key || key.length < 16)
    throw new Error('Upload signing is unavailable.'); return key; }
export function signHomeworkUpload(scope: HomeworkUploadScope, file: UploadedHomeworkFile, now = Date.now()) {
    const payload = Buffer.from(JSON.stringify({ scope, file, expires: now + 12 * 60 * 60 * 1000 })).toString('base64url');
    return payload + '.' + createHmac('sha256', secret()).update(payload).digest('base64url');
}
export function readHomeworkUploads(form: FormData, scope: HomeworkUploadScope, now = Date.now()): UploadedHomeworkFile[] {
    const tokens = form.getAll('uploadReceipt').map(String);
    if (tokens.length > 10)
        throw new HomeworkInputError('Choose up to 10 new files at a time.');
    const files = tokens.map(token => {
        try {
            if (token.length > 16000)
                throw new Error();
            const [payload, signature, extra] = token.split('.');
            if (!payload || !signature || extra)
                throw new Error();
            const expected = createHmac('sha256', secret()).update(payload).digest();
            const received = Buffer.from(signature, 'base64url');
            if (expected.length !== received.length || !timingSafeEqual(expected, received))
                throw new Error();
            const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
                scope: HomeworkUploadScope;
                file: UploadedHomeworkFile;
                expires: number;
            };
            if (!Number.isFinite(data.expires) || data.expires < now || Object.keys({ ...scope, ...data.scope }).some(key => scope[key as keyof HomeworkUploadScope] !== data.scope[key as keyof HomeworkUploadScope]))
                throw new Error();
            if (!data.file.id || !data.file.name || !/^https:\/\//.test(data.file.url))
                throw new Error();
            return data.file;
        }
        catch {
            throw new HomeworkInputError('An upload is expired or no longer matches this task. Remove it and upload that file again.');
        }
    });
    validateHomeworkFiles(files);
    return files;
}
