import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { getParentDashboardData, getStudentDashboardData } from '@/lib/dashboard/family';
import { teacherHomeworkForManagement } from '@/lib/homework/manage';
import { canSeeTeacherProgramme } from '@/lib/teacher/programme-scope';
import { uploadStudentSubmissionFile, uploadTeacherMaterial } from '@/lib/google-drive/materials';
import { signHomeworkUpload, type HomeworkUploadScope } from '@/lib/homework/upload-receipt';
import { HomeworkInputError, validateHomeworkFiles } from '@/lib/homework/upload-policy';
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
    try {
        const origin = request.headers.get('origin'), host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim();
        if (!origin || new URL(origin).host !== host || request.headers.get('sec-fetch-site') === 'cross-site')
            return NextResponse.json({ error: 'Please upload from your portal.' }, { status: 403 });
    }
    catch {
        return NextResponse.json({ error: 'Please upload from your portal.' }, { status: 403 });
    }
    const session = await getCurrentSession();
    if (!session)
        return NextResponse.json({ error: 'Please sign in again before uploading.' }, { status: 401 });
    if (Number(request.headers.get('content-length') || 0) > 21 * 1024 * 1024)
        return NextResponse.json({ error: 'Each homework file must be 20 MB or smaller.' }, { status: 413 });
    try {
        const reader = request.body?.getReader();
        if (!reader)
            throw new HomeworkInputError('Choose a homework file.');
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                break;
            bytes += value.byteLength;
            if (bytes > 21 * 1024 * 1024) {
                await reader.cancel();
                return NextResponse.json({ error: 'Each homework file must be 20 MB or smaller.' }, { status: 413 });
            }
            chunks.push(value);
        }
        const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': request.headers.get('content-type') || '' } }).formData(), file = form.get('file');
        if (!(file instanceof File))
            throw new HomeworkInputError('Choose a homework file.');
        validateHomeworkFiles([file]);
        let scope: HomeworkUploadScope, uploaded: {
            id: string;
            name: string;
            webViewLink?: string | null;
            mimeType?: string | null;
        };
        if (session.user.role === 'TEACHER') {
            const taskId = String(form.get('taskId') || ''), programId = String(form.get('programId') || ''), draftId = String(form.get('uploadDraftId') || '');
            if (!draftId || draftId.length > 100)
                throw new HomeworkInputError('Reopen the homework form before uploading.');
            const teacher = await db.teacherProfile.findUnique({ where: { userId: session.user.id }, include: { user: true, programAssignments: true } });
            const program = await db.program.findUnique({ where: { id: programId } });
            if (!teacher || !program || !teacher.programAssignments.some(item => item.programId === programId) || !canSeeTeacherProgramme(teacher.user, program))
                return NextResponse.json({ error: 'This programme is not assigned to you.' }, { status: 403 });
            if (taskId) {
                const existing = await teacherHomeworkForManagement(session.user.id, taskId);
                if (existing.task.programId !== programId)
                    return NextResponse.json({ error: 'This homework is not available.' }, { status: 403 });
            }
            scope = { userId: session.user.id, kind: 'teacher', programId, draftId, ...(taskId ? { taskId } : {}) };
            uploaded = await uploadTeacherMaterial({ programId, teacherUserId: session.user.id, file, title: file.name, folderName: 'Tasks', purpose: 'task', publishToStudents: true, suppressNotifications: true });
        }
        else if (session.user.role === 'PARENT' || session.user.role === 'STUDENT') {
            const dashboard = session.user.role === 'PARENT' ? await getParentDashboardData(session.user.id) : null;
            const child = session.user.role === 'PARENT' ? dashboard?.children.find(child => child.id === String(form.get('childId') || '')) : (await getStudentDashboardData(session.user.id))?.child;
            const assignmentId = String(form.get('assignmentId') || '');
            if (!child || child.accessLocked || !child.assignments.some(task => task.id === assignmentId))
                return NextResponse.json({ error: 'This task is not available for this learner.' }, { status: 403 });
            const assignment = await db.assignment.findUnique({ where: { id: assignmentId }, include: { program: true } });
            const enrollment = assignment ? await db.enrollment.findFirst({ where: { studentId: child.id, status: { in: ['ACTIVE', 'CONFIRMED', 'COMPLETED'] }, OR: [{ programId: assignment.programId }, { program: { slug: 'full-bundle' } }] } }) : null;
            if (!assignment || !enrollment)
                return NextResponse.json({ error: 'Homework access is not active for this programme.' }, { status: 403 });
            scope = { userId: session.user.id, kind: 'student', programId: assignment.programId, studentId: child.id, assignmentId };
            uploaded = await uploadStudentSubmissionFile({ studentId: child.id, studentName: child.name, programId: assignment.programId, programTitle: assignment.program.title, assignmentId, assignmentTitle: assignment.title, submissionType: 'homework', file });
        }
        else
            return NextResponse.json({ error: 'This account cannot upload homework.' }, { status: 403 });
        if (!uploaded.webViewLink)
            throw new Error('Upload did not return a file link.');
        const saved = { size: file.size, id: uploaded.id, name: uploaded.name, url: uploaded.webViewLink, mimeType: uploaded.mimeType ?? file.type ?? null };
        return NextResponse.json({ receipt: signHomeworkUpload(scope, saved), file: saved }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    catch (error) {
        console.error('[homework-upload]', error instanceof Error ? error.name : 'Unknown error');
        return NextResponse.json({ error: error instanceof HomeworkInputError ? error.message : 'This file could not upload. Your form is kept; retry this file.' }, { status: error instanceof HomeworkInputError ? 400 : 503 });
    }
}
