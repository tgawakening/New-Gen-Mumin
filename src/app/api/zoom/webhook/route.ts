import { hasScheduleEnded } from "@/lib/live-classes/schedule-lifecycle";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { after, NextRequest, NextResponse } from "next/server";

import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { closeOpenZoomAttendanceIntervals, reconcileZoomParticipantReport, recordZoomParticipantJoined, recordZoomParticipantLeft } from "@/lib/live-classes/attendance";
import { recordLiveClassSessionEnd, recordLiveClassSessionFromRecording, recordLiveClassSessionOccurrence } from "@/lib/live-classes/occurrences";
import { notifyRosteredUsersClassStarted } from "@/lib/live-classes/notifications";
import {
  cleanLiveClassTitle,
  enrollmentMatchesLiveClassAudience,
  getLiveClassAudienceGroup,
  getScheduleRosterStudentIds,
  isLiveClassVisibleToStudents,
} from "@/lib/live-classes/service";

function attendanceIntegration(request: NextRequest) {
  return request.nextUrl.searchParams.get("integration") === "attendance";
}

function webhookSecret(request: NextRequest) {
  if (!env.success) return undefined;
  return attendanceIntegration(request) ? env.data.ZOOM_ATTENDANCE_WEBHOOK_SECRET_TOKEN : env.data.ZOOM_WEBHOOK_SECRET_TOKEN;
}

function hashWithSecret(request: NextRequest, value: string) {
  const secret = webhookSecret(request);
  if (!secret) return null;
  return createHmac("sha256", secret).update(value).digest("hex");
}

function fallbackRecordingFileId(scheduleId: string, playUrl: string) {
  return `${scheduleId}-${createHash("sha256").update(playUrl).digest("hex").slice(0, 32)}`;
}

function choosePrimaryRecordingFile(files: Array<{
  id?: string;
  play_url?: string;
  download_url?: string;
  file_type?: string;
  recording_type?: string;
  file_size?: number;
  recording_start?: string;
  recording_end?: string;
}>) {
  const playable = files.filter((file) => {
    const fileType = (file.file_type ?? "").toUpperCase();
    const playUrl = (file.play_url ?? "").toLowerCase();
    if (!file.play_url) return false;
    if (["CHAT", "CC", "TRANSCRIPT", "TIMELINE", "SUMMARY"].includes(fileType)) return false;
    if (playUrl.includes("file_type=chat")) return false;
    return fileType === "MP4" || !fileType;
  });

  const layoutScore = (file: (typeof playable)[number]) => {
    const layout = (file.recording_type ?? "").toLowerCase();
    if (layout.includes("shared_screen_with_speaker_view")) return 500;
    if (layout.includes("shared_screen_with_gallery_view")) return 480;
    if (layout.includes("shared_screen")) return 450;
    if (layout.includes("active_speaker") || layout.includes("speaker_view")) return 300;
    if (layout.includes("gallery_view")) return 250;
    return 100;
  };

  return playable.sort((left, right) =>
    layoutScore(right) - layoutScore(left) || (right.file_size ?? 0) - (left.file_size ?? 0),
  )[0] ?? null;
}

function isRecordingTableUnavailable(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code) : "";
  return code === "P2021" || code === "P2022" || message.includes("LiveClassRecording");
}

async function hasDriveRecordingColumns() {
  try {
    const rows = await db.$queryRawUnsafe<Array<{ COLUMN_NAME: string }>>(
      "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'LiveClassRecording' AND COLUMN_NAME IN ('driveFileId', 'driveViewUrl', 'driveFolderId', 'storageProvider')",
    );
    return rows.length >= 4;
  } catch {
    return false;
  }
}

function verifyZoomSignature(request: NextRequest, rawBody: string) {
  const secret = webhookSecret(request);
  if (!secret) return false;

  const timestamp = request.headers.get("x-zm-request-timestamp");
  const signature = request.headers.get("x-zm-signature");
  if (!timestamp || !signature || !/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const expected = `v0=${hashWithSecret(request, `v0:${timestamp}:${rawBody}`)}`;
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  let parsed: unknown;
  try { parsed = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  if (!parsed || typeof parsed !== "object") return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  const payload = parsed as {
    event?: string;
    payload?: {
      plainToken?: string;
      object?: {
        id?: string | number;
        uuid?: string;
        topic?: string;
        join_url?: string;
        host_email?: string;
        end_time?: string;
        start_time?: string;
        participant?: {
          id?: string;
          user_id?: string;
          user_name?: string;
          email?: string;
          join_time?: string;
          leave_time?: string;
          duration?: number;
        };
        recording_files?: Array<{
          id?: string;
          play_url?: string;
          download_url?: string;
          file_type?: string;
          file_size?: number;
          recording_start?: string;
          recording_end?: string;
        }>;
      };
    };
  };

  if (payload.event === "endpoint.url_validation" && payload.payload?.plainToken) {
    const encryptedToken = hashWithSecret(request, payload.payload.plainToken);
    if (!encryptedToken) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
    return NextResponse.json({ plainToken: payload.payload.plainToken, encryptedToken });
  }

  if (!verifyZoomSignature(request, rawBody)) {
    return NextResponse.json({ error: "Invalid Zoom webhook signature." }, { status: 401 });
  }

  // Validate the new endpoint before switching event processing. The old app
  // remains responsible for recording events even after the attendance cutover.
  const attendanceEvent = ["meeting.started", "meeting.ended", "meeting.participant_joined", "meeting.participant_left"].includes(payload.event ?? "");
  const dedicatedActive = env.success && env.data.ZOOM_ATTENDANCE_WEBHOOK_ACTIVE === "true"
    && !!env.data.ZOOM_ATTENDANCE_ACCOUNT_ID && !!env.data.ZOOM_ATTENDANCE_CLIENT_ID
    && !!env.data.ZOOM_ATTENDANCE_CLIENT_SECRET && !!env.data.ZOOM_ATTENDANCE_WEBHOOK_SECRET_TOKEN;
  if (attendanceIntegration(request) && (!dedicatedActive || !attendanceEvent)) return NextResponse.json({ received: true, ignored: "attendance-integration-not-active-or-event-not-enabled" });
  if (!attendanceIntegration(request) && dedicatedActive && attendanceEvent) return NextResponse.json({ received: true, ignored: "dedicated-attendance-integration" });

  const meetingId = payload.payload?.object?.id ? String(payload.payload.object.id) : null;
  if (!meetingId) {
    return NextResponse.json({ received: true });
  }

  const schedules = await db.classSchedule.findMany({
    where: {
      OR: [{ meetingId }, { recurringSeriesId: meetingId }],
    },
    include: {
      scheduleRosters: { select: { studentId: true } },
      teacher: { include: { user: true } },
      program: {
        include: {
          enrollments: {
            where: { status: { in: ["ACTIVE", "CONFIRMED", "COMPLETED"] } },
            include: {
              parent: { include: { user: true } },
              student: {
                include: {
                  user: true,
                  registrationStudents: {
                    select: {
                      countryCode: true,
                      countryName: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const eventObject = payload.payload?.object;
  const eventDate = new Date(eventObject?.start_time ?? eventObject?.participant?.join_time ?? eventObject?.participant?.leave_time ?? eventObject?.end_time ?? Date.now());
  if (!Number.isFinite(eventDate.getTime())) return NextResponse.json({ error: "Invalid event time." }, { status: 400 });
  const normalized = (value?: string | null) => (value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const relevant = schedules.filter(item => !hasScheduleEnded(item, eventDate.getTime()) && (!item.startsOn || item.startsOn <= eventDate));
  const topic = normalized(eventObject?.topic);
  const host = eventObject?.host_email?.trim().toLowerCase();
  let candidates = relevant;
  const byTopic = topic ? candidates.filter(item => normalized(cleanLiveClassTitle(item.title)) === topic) : [];
  if (byTopic.length) candidates = byTopic;
  const byHost = host ? candidates.filter(item => item.teacher.user.email.trim().toLowerCase() === host) : [];
  if (byHost.length) candidates = byHost;
  const attendanceWrite = payload.event === "meeting.participant_joined" || payload.event === "meeting.participant_left" || payload.event === "meeting.ended";
  if (attendanceWrite && candidates.length !== 1) {
    console.warn("Ignored Zoom attendance event with no unique class mapping", { meetingId, candidateCount: candidates.length });
    return NextResponse.json({ received: true, ignored: "ambiguous-or-inactive-schedule" });
  }
  const schedule = attendanceWrite ? candidates[0] : schedules[0];
  if (!schedule) {
    return NextResponse.json({ received: true });
  }

  const participant = payload.payload?.object?.participant;
  if (payload.event === "meeting.participant_joined" && participant) {
    await recordZoomParticipantJoined(schedule.id, {
      meetingId,
      meetingUuid: payload.payload?.object?.uuid,
      participantId: participant.user_id ?? participant.id,
      email: participant.email,
      name: participant.user_name,
      occurredAt: participant.join_time ? new Date(participant.join_time) : new Date(),
    });
    return NextResponse.json({ received: true });
  }

  if (payload.event === "meeting.participant_left" && participant) {
    await recordZoomParticipantLeft(schedule.id, {
      meetingId,
      meetingUuid: payload.payload?.object?.uuid,
      participantId: participant.user_id ?? participant.id,
      email: participant.email,
      name: participant.user_name,
      occurredAt: participant.leave_time ? new Date(participant.leave_time) : new Date(),
      durationSeconds: participant.duration,
      joinedAt: participant.join_time ? new Date(participant.join_time) : undefined,
    });
    return NextResponse.json({ received: true });
  }

  if (payload.event === "meeting.started") {
    const activeSchedules = schedules.filter(item => !hasScheduleEnded(item));
    const normalize = (value?: string | null) => (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const hostEmail = payload.payload?.object?.host_email?.trim().toLowerCase();
    const topic = normalize(payload.payload?.object?.topic);
    const hostMatches = hostEmail ? activeSchedules.filter((item) => item.teacher.user.email.trim().toLowerCase() === hostEmail) : [];
    const topicPool = hostMatches.length ? hostMatches : activeSchedules;
    const topicMatches = topic ? topicPool.filter((item) => normalize(cleanLiveClassTitle(item.title)) === topic) : [];
    const startedSchedules = topicMatches.length ? topicMatches : hostMatches.length ? hostMatches : activeSchedules.length === 1 ? activeSchedules : [];
    if (!startedSchedules.length) {
      console.warn("Ignored ambiguous Zoom meeting.started event", { meetingId, hostEmail, topic, scheduleCount: schedules.length });
      return NextResponse.json({ received: true, ignored: "ambiguous-schedule" });
    }
    const users = new Map<string, "admin" | "teacher" | "student" | "parent">();

    const admins = await db.user.findMany({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    for (const admin of admins) users.set(admin.id, "admin");

    let newStarts = 0;
    for (const matchingSchedule of startedSchedules) {
      const created = await recordLiveClassSessionOccurrence({
        scheduleId: matchingSchedule.id,
        teacherUserId: matchingSchedule.teacher.user.id,
        meetingId,
        source: "zoom-webhook",
        startedAt: eventObject?.start_time ? new Date(eventObject.start_time) : undefined,
      });
      if (created === false) continue;
      newStarts++;
      await notifyRosteredUsersClassStarted(matchingSchedule.id);
      users.set(matchingSchedule.teacher.user.id, "teacher");


    }

    if (!newStarts) return NextResponse.json({ received: true, duplicate: true });
    const title = cleanLiveClassTitle(startedSchedules[0].title);
    await db.notification.createMany({
      data: [...users.entries()].map(([userId, role]) => ({
        userId,
        title: "Live class is now open",
        body: `${title} has started on Zoom. Open your schedule to join.`,
        href: role === "admin"
          ? "/admin/classes"
          : role === "teacher"
            ? "/teacher/schedule"
            : role === "parent"
              ? "/parent/schedule"
              : "/student/schedule",
      })),
    });
  }

  if (payload.event === "meeting.ended") {
    const endedAt = payload.payload?.object?.end_time ? new Date(payload.payload.object.end_time) : new Date();
    for (const matchingSchedule of candidates) {
      // The end event contains the actual meeting start; recover a missed start
      // without guessing the duration or sending a late class-start reminder.
      if (eventObject?.start_time) await recordLiveClassSessionOccurrence({
        scheduleId: matchingSchedule.id, teacherUserId: matchingSchedule.teacher.user.id,
        meetingId, startedAt: new Date(eventObject.start_time), source: "zoom-webhook",
      });
      await recordLiveClassSessionEnd({
        scheduleId: matchingSchedule.id,
        meetingId,
        endedAt,
        startedAt: eventObject?.start_time ? new Date(eventObject.start_time) : undefined,
      });
    }
    await closeOpenZoomAttendanceIntervals(schedule.id, meetingId, endedAt);
    after(async () => {
      // Reports can lag the end webhook. Retry briefly; recording completion
      // provides a further reconciliation opportunity without inventing duration.
      for (const delay of [0, 2000, 5000, 10000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        try {
          if (await reconcileZoomParticipantReport(schedule.id, meetingId, payload.payload?.object?.uuid)) return;
        } catch (error) {
          if (delay === 10000) console.error("Post-meeting attendance reconciliation failed", error);
        }
      }
    });

    return NextResponse.json({ received: true });
  }

  if (payload.event === "recording.completed") {
    if (candidates.length === 1) await reconcileZoomParticipantReport(candidates[0].id, meetingId, payload.payload?.object?.uuid).catch((error) => console.error("Unable to reconcile Zoom attendance", error));
    const primaryFile = choosePrimaryRecordingFile(payload.payload?.object?.recording_files ?? []);
    if (!primaryFile) {
      return NextResponse.json({ received: true, recordings: 0 });
    }
    const driveColumnsAvailable = await hasDriveRecordingColumns();

    for (const file of [primaryFile]) {
      const recordingFileId = file.id ?? fallbackRecordingFileId(schedule.id, file.play_url!);
      const recordingStart = file.recording_start ? new Date(file.recording_start) : null;
      const recordingEnd = file.recording_end ? new Date(file.recording_end) : null;
      if (recordingStart && recordingEnd) {
        await recordLiveClassSessionEnd({
          scheduleId: schedule.id,
          meetingId,
          startedAt: recordingStart,
          endedAt: recordingEnd,
        });
        await recordLiveClassSessionFromRecording({
          scheduleId: schedule.id,
          teacherUserId: schedule.teacher.user.id,
          meetingId,
          recordingStart,
          recordingEnd,
        });
      }
      try {
        await db.liveClassRecording.upsert({
          where: {
            recordingFileId,
          },
          create: {
            scheduleId: schedule.id,
            recordingFileId,
            meetingId,
            topic: payload.payload?.object?.topic ?? schedule.title,
            fileType: file.file_type ?? null,
            playUrl: file.play_url!,
            downloadUrl: file.download_url ?? null,
            ...(driveColumnsAvailable
              ? {
                  driveFileId: null,
                  driveViewUrl: null,
                  driveFolderId: null,
                  storageProvider: "zoom",
                }
              : {}),
            recordingStart,
            recordingEnd,
            fileSize: typeof file.file_size === "number" ? BigInt(file.file_size) : null,
          },
          update: {
            playUrl: file.play_url!,
            downloadUrl: file.download_url ?? null,
            ...(driveColumnsAvailable
              ? {
                  storageProvider: "zoom",
                }
              : {}),
            fileType: file.file_type ?? null,
            recordingStart,
            recordingEnd,
            fileSize: typeof file.file_size === "number" ? BigInt(file.file_size) : null,
            deletedAt: null,
          },
        });
      } catch (error) {
        if (isRecordingTableUnavailable(error)) {
          console.error("Live class recordings table is not available yet.", error);
          return NextResponse.json({ received: true, recordings: 0, storage: "pending" });
        }
        throw error;
      }
    }

    const savedRecording = await db.liveClassRecording.findUnique({
      where: { recordingFileId: primaryFile.id ?? fallbackRecordingFileId(schedule.id, primaryFile.play_url!) },
      select: { id: true },
    });
    if (savedRecording) {
      const admins = await db.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
      const title = cleanLiveClassTitle(payload.payload?.object?.topic ?? schedule.title);
      await db.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          title: "Recording ready for Drive import",
          body: `${title} is available from Zoom and queued for Google Drive processing.`,
          href: "/admin/recordings",
        })),
      });
    }

    return NextResponse.json({ received: true, recordings: 1 });
  }

  return NextResponse.json({ received: true });
}
