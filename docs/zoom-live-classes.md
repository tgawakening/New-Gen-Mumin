# Zoom Live Classes

## Admin Workflow

1. Sign in as admin.
2. Open `/admin/classes`.
3. Select `Whole Gen-Mumin` for an all-program session, or choose one program.
4. Select one or more teachers. For whole-bundle introductory sessions, select all contributing teachers.
5. Choose weekday, start time, end time, timezone, and Zoom controls.
6. Keep `Create recurring Zoom meeting immediately` checked.
7. Submit the form.

The LMS creates weekly `ClassSchedule` records, asks Zoom to create a recurring weekly meeting, stores the Zoom join URL, and notifies the assigned teacher plus active enrolled students and parents.

## Teacher Request Workflow

1. Teacher opens `/teacher/live-sessions`.
2. Teacher selects one of their assigned programs.
3. Teacher enters session title, weekly day, start/end time, and timezone.
4. LMS creates a pending schedule marked `Zoom Pending Approval`.
5. Admin receives an in-app notification and email.
6. Admin opens `/admin/classes`, approves the request, and the LMS creates the Zoom recurring meeting.
7. Teacher receives approval notification and email.
8. Students and parents enrolled in that program receive LMS notifications.

## Student LMS Flow

1. Student opens `/student`.
2. The next upcoming live class appears in the `Next class` card.
3. The card shows provider, teacher, timezone, and a countdown.
4. The Zoom join button opens 15 minutes before the class.
5. Student opens `/student/courses` to see upcoming sessions inside each program card.
6. The full schedule and notifications are also available at `/student/schedule`.

## Parent LMS Flow

1. Parent opens `/parent`.
2. The selected child's next upcoming live class appears in the `Next class` card.
3. Parent opens `/parent/courses` to see upcoming sessions inside each child program card.
4. Parent can also open `/parent/schedule` to see each child's timetable and Zoom join links.

## Zoom Options Supported

- Recurring weekly meeting
- Timezone
- Waiting room
- Join before host
- Mute participants on entry
- Cloud/local/no automatic recording
- Optional passcode

## Recommended Operating Procedure

1. Admin creates normal weekly program sessions from `/admin/classes`.
2. Admin uses `Whole Gen-Mumin` for intros, parent orientation, open days, or full-bundle sessions.
3. Teachers request extra revision or support sessions from `/teacher/live-sessions`.
4. Admin approves teacher requests before students see join links.
5. Students use `/student` for the default next-session countdown.
6. Students use `/student/courses` for program-specific upcoming sessions.
7. Zoom webhook sends “meeting started” notifications after Zoom confirms the event.

## Zoom Webhook

Use this endpoint in the Zoom app:

```text
https://genmumin.com/api/zoom/webhook
```

Enabled events:

- Meeting has started
- Recording completed

## Required Environment Variables

```env
ZOOM_ACCOUNT_ID=""
ZOOM_CLIENT_ID=""
ZOOM_CLIENT_SECRET=""
ZOOM_HOST_USER_ID=""
ZOOM_TEACHER_HOSTS_JSON='{"teacher1@example.com":"teacher1@example.com","teacher2@example.com":"teacher2@example.com"}'
ZOOM_WEBHOOK_SECRET_TOKEN=""
LIVE_CLASS_REMINDER_MINUTES="15"
```

`ZOOM_HOST_USER_ID` can be the Zoom host email address.

## Concurrent Teacher Meetings

`Join before host` does not bypass Zoom's concurrent-meeting limit. Give every teacher who may teach at the same time a separate licensed user under the same Zoom account, then map the teacher's portal email to that Zoom user in `ZOOM_TEACHER_HOSTS_JSON`.

New meetings are created under the mapped teacher. If a teacher is not mapped, meeting creation falls back to `ZOOM_HOST_USER_ID`. Existing recurring meetings keep their original host, so recreate them after adding the mapping.

In the Zoom web portal, configure these settings for the teacher users or lock them at account/group level:

- `Waiting Room`: off when students must enter before the teacher.
- `Allow participants to join before host`: on.
- `Screen sharing` > `Who can share?`: `All Participants` if a teacher is joining as a participant.
- `Automatic recording`: `Record in the cloud`.
- Cloud recording: enable `Record active speaker with shared screen`, `Record gallery view with shared screen`, and `Record shared screen separately`.

A teacher should use `Start as host` for a meeting assigned to their Zoom user. `Join as member` is only a participant fallback; it does not grant host controls and cannot overcome a meeting owned by another host who already has a meeting running.

## Dedicated attendance app and January 2027 policy

The attendance-only Server-to-Server OAuth app does not need the existing recording or meeting-creation credentials. Never replace existing `ZOOM_*` secrets with the new attendance app's values. Configure these server-side encrypted variables using regenerated credentials:

- `ZOOM_ATTENDANCE_ACCOUNT_ID`
- `ZOOM_ATTENDANCE_CLIENT_ID`
- `ZOOM_ATTENDANCE_CLIENT_SECRET`
- `ZOOM_ATTENDANCE_WEBHOOK_SECRET_TOKEN`
- `ZOOM_ATTENDANCE_WEBHOOK_ACTIVE=false` (initially)

Dedicated event notification endpoint: `https://genmumin.com/api/zoom/webhook?integration=attendance`

After deploying, validate that URL in the dedicated Zoom app using its secret token.
Subscribe to Meeting started, Meeting ended, Participant/host joined meeting, and Participant/host left meeting.
Keep the existing recording app's webhook and cloud-recording permissions unchanged.
Use the authenticated admin Zoom diagnostics at `/api/admin/zoom/diagnostics` to verify participant access.
When all credentials, scopes, and event subscriptions are verified, set `ZOOM_ATTENDANCE_WEBHOOK_ACTIVE=true` and restart the web service. This flag routes attendance events to the dedicated app; old recording events still work. To return attendance events to the original app, set the flag false.

From 5 January 2027 (Pakistan time), an authenticated portal join only records intent, not a point award. A matched Zoom learner must have closed, non-overlapping connection intervals covering at least half the scheduled class duration. Early entry before Zoom starts and disconnected gaps do not qualify. Missing leave events are not assumed to last until meeting end. Short verified visits remain participation records without automatic points. Unmatched learners remain unconfirmed; obtain verified evidence through existing admin attendance recovery. Parent self-confirmation remains limited to historical dates. Existing points are not recalculated. One award of 25 points is retained per attendance requirement, including alternative same-day slots.

Test a 60-minute meeting with a learner attending 29m59s (no award), another attending 30m (25 points), a reconnect, shared family device, direct Zoom link, wrong-programme learner, and a recording from the original app. Retry participant reports after the meeting if Zoom has not generated them yet. The short automatic retry window and recording reconciliation do not replace review of incomplete or delayed reports.
