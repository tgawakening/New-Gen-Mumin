"use client";
import { FormSubmitButton } from "@/components/dashboard/FormSubmitButton";
export function SubscriptionCancellationForm({
  fingerprint,
  reason = "",
  retry = false,
  action,
  feeFree = false,
}: {
  fingerprint: string;
  reason?: string;
  retry?: boolean;
  feeFree?: boolean;
  action: (form: FormData) => void | Promise<void>;
}) {
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="fingerprint" value={fingerprint} />
      <label className="grid gap-2 font-semibold">
        Reason
        <input
          name="reason"
          maxLength={500}
          required
          defaultValue={reason}
          className="min-h-11 min-w-0 rounded-xl border px-3"
        />
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="confirmed" required className="mt-1" />
        <span>
          {feeFree
            ? "I confirm stopping future billing and granting fee-free active enrolment for every child and programme listed on this order."
            : "I confirm cancellation for every child and programme listed on this order, including any shared family subscription."}
        </span>
      </label>
      <FormSubmitButton
        pendingLabel={
          feeFree
            ? "Stopping billing and granting fee-free access…"
            : "Stopping billing and enrolment…"
        }
        className="min-h-12 rounded-full bg-red-800 px-5 py-3 font-semibold text-white disabled:opacity-60"
      >
        {retry
          ? "Retry provider cancellation"
          : feeFree
            ? "Stop billing & keep enrolment active"
            : "Confirm cancellation"}
      </FormSubmitButton>
    </form>
  );
}
