import {
  buildLessonPayload,
  parseLessonPayload,
} from "@/lib/genm/published-content";
type Input = Parameters<typeof buildLessonPayload>[0];
/** Text edits must not silently discard uploaded files or curriculum placement. */
export function editedLessonSummary(
  previous: { summary: string; homework: string | null } | null,
  input: Input,
) {
  const old = previous
    ? parseLessonPayload(previous.summary, previous.homework)
    : null;
  const attachments = [
    ...new Map(
      [...(old?.attachments || []), ...(input.attachments || [])].map(
        (file) => [file.id, file],
      ),
    ).values(),
  ];
  return buildLessonPayload({
    ...input,
    attachments,
    weekLabel: input.weekLabel ?? old?.weekLabel ?? null,
    termId: input.termId ?? old?.termId ?? null,
    parentPrompt: input.parentPrompt ?? old?.parentPrompt ?? null,
    materials: input.materials ?? old?.materials ?? null,
  });
}
