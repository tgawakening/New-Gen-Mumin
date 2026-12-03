import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentSession } from "@/lib/auth/session";
import { canAccessAdminFinance } from "@/lib/admin/access";
import {
  cancellationPreview,
  cancelAdminOrder,
} from "@/lib/payments/admin-cancellation";
import { adminCancellation } from "@/lib/payments/cancellation-policy";
import { SubscriptionCancellationForm } from "@/components/admin/SubscriptionCancellationForm";
export default async function CancelOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const user = await getCurrentSession();
  if (
    !user ||
    user.user.role !== "ADMIN" ||
    !(await canAccessAdminFinance(user.user.id))
  )
    redirect("/admin");
  const { orderId } = await params;
  const query = await searchParams;
  const preview = await cancellationPreview(orderId);
  const marker = adminCancellation(preview.order.metadata);
  async function cancel(form: FormData) {
    "use server";
    const current = await getCurrentSession();
    if (
      !current ||
      current.user.role !== "ADMIN" ||
      !(await canAccessAdminFinance(current.user.id))
    )
      redirect("/admin");
    if (form.get("confirmed") !== "on")
      throw new Error("Confirm every affected child and programme first.");
    let error = "";
    try {
      await cancelAdminOrder(
        orderId,
        String(form.get("fingerprint") || ""),
        current.user.id,
        String(form.get("reason") || ""),
      );
    } catch (cause) {
      error =
        cause instanceof Error
          ? cause.message
          : "Cancellation failed. Review provider status before retrying.";
    }
    for (const path of [
      "/admin/orders",
      "/admin/students",
      "/admin/registrations",
      "/admin/monthly-payments",
      "/admin/subscriptions",
      "/parent",
      "/student",
      "/teacher",
      "/parent/courses",
      "/student/courses",
      "/parent/schedule",
      "/student/schedule",
    ])
      revalidatePath(path, "layout");
    revalidatePath(`/admin/orders/${orderId}/cancel`);
    redirect(
      `/admin/orders/${orderId}/cancel?${error ? "error=" + encodeURIComponent(error) : "done=1"}`,
    );
  }
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8 text-[#22304a]">
      <Link href="/admin/subscriptions" className="inline-block py-2 underline">
        Back to subscriptions
      </Link>
      <h1 className="text-2xl font-semibold">
        Cancel subscription and programme enrolment
      </h1>
      <section className="space-y-4 rounded-3xl bg-white p-5">
        <h2 className="text-xl font-semibold">{preview.order.orderNumber}</h2>
        <p>
          Parent:{" "}
          <strong>
            {preview.order.parent.user.firstName}{" "}
            {preview.order.parent.user.lastName}
          </strong>{" "}
          · {preview.order.parent.user.email}
        </p>
        <p>Payment provider: {preview.order.gateway}</p>
        <p className="rounded-xl bg-amber-50 p-3 text-sm">
          A family checkout can share one subscription. Cancelling this order
          stops billing for{" "}
          <strong>all children and programmes listed below</strong>. It removes
          their active programme access immediately. Paid receipts, assessments
          and history are retained. No refund or additional charge is issued.
        </p>
        <Link
          href={`/admin/subscriptions?parent=${preview.order.parentId}`}
          className="inline-block py-2 text-sm underline"
        >
          Review other orders for this parent (not cancelled automatically)
        </Link>
        <ul className="space-y-2">
          {preview.enrollments.map((row) => (
            <li key={row.id} className="rounded-xl border p-3">
              <strong>
                {row.student.displayName ||
                  [row.student.user.firstName, row.student.user.lastName]
                    .filter(Boolean)
                    .join(" ")}
              </strong>{" "}
              · {row.program.title} · {row.status}
            </li>
          ))}
        </ul>
        {!preview.enrollments.length && (
          <p>
            No provisioned programme enrolments on this order.
            Registration/provider records still require review.
          </p>
        )}
        {query.error && (
          <p role="alert" className="rounded-xl bg-red-50 p-3">
            {query.error}
          </p>
        )}
        {marker?.state === "COMPLETE" ? (
          <p role="status" className="rounded-xl bg-green-50 p-3 font-semibold">
            Cancellation complete. Future billing for this order is stopped and
            its programme access is cancelled.
          </p>
        ) : (
          <>
            {marker && (
              <p role="status" className="rounded-xl bg-amber-50 p-3">
                Programme access is cancelled. Provider billing cancellation
                still needs verification. Retry below; do not assume future
                deductions have stopped yet.
              </p>
            )}
            <SubscriptionCancellationForm
              fingerprint={preview.fingerprint}
              reason={marker?.reason}
              retry={!!marker}
              action={cancel}
            />
          </>
        )}
      </section>
    </main>
  );
}
