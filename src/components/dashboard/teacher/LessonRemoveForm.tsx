"use client";
import { FormSubmitButton } from "@/components/dashboard/FormSubmitButton";
export function LessonRemoveForm({
  id,
  title,
  action,
}: {
  id: string;
  title: string;
  action: (form: FormData) => void | Promise<void>;
}) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (
          !window.confirm(
            `Remove “${title}” from the lesson list and family course pages?\n\nSeparate tasks, quizzes, recordings and stored files will be kept.`,
          )
        )
          event.preventDefault();
      }}
    >
      <input type="hidden" name="lessonLogId" value={id} />
      <FormSubmitButton
        pendingLabel="Removing…"
        className="inline-flex min-h-11 items-center rounded-full border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800 disabled:opacity-60"
      >
        Remove
      </FormSubmitButton>
    </form>
  );
}
