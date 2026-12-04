import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth/session";
import { canAccessAdminFinance } from "@/lib/admin/access";
import { adminCancellation } from "@/lib/payments/cancellation-policy";
export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; student?: string; parent?: string }>;
}) {
  const session = await getCurrentSession();
  if (
    !session ||
    session.user.role !== "ADMIN" ||
    !(await canAccessAdminFinance(session.user.id))
  )
    redirect("/admin");
  const { q, student, parent } = await searchParams;
  const words = (q || "").trim().slice(0, 120).split(/\s+/).filter(Boolean);
  const orders = await db.order.findMany({
    where: {
      ...(parent ? { parentId: parent } : {}),
      ...(student
        ? {
            items: {
              some: {
                OR: [
                  { enrollment: { studentId: student } },
                  {
                    registrationItem: {
                      registrationStudent: { studentProfileId: student },
                    },
                  },
                ],
              },
            },
          }
        : {}),
      ...(words.length
        ? {
            AND: words.map((word) => ({
              OR: [
                { parent: { user: { firstName: { contains: word } } } },
                { parent: { user: { lastName: { contains: word } } } },
                { parent: { user: { email: { contains: word } } } },
                {
                  items: {
                    some: {
                      enrollment: {
                        student: { displayName: { contains: word } },
                      },
                    },
                  },
                },
              ],
            })),
          }
        : {}),
    },
    include: {
      parent: { include: { user: true } },
      items: {
        include: {
          enrollment: {
            include: { student: { include: { user: true } }, program: true },
          },
          subscription: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 text-[#22304a]">
      <Link href="/admin/orders" className="inline-block py-2 underline">
        Back to Orders
      </Link>
      <h1 className="text-2xl font-semibold">
        Subscriptions and programme cancellation
      </h1>
      <form className="flex flex-wrap gap-3">
        <input
          aria-label="Parent or child name / email"
          name="q"
          defaultValue={q}
          placeholder="Parent or child name / email"
          className="min-h-11 min-w-0 flex-1 rounded-xl border px-3"
        />
        <button className="rounded-full bg-[#22304a] px-5 py-3 text-white">
          Search
        </button>
      </form>
      <p className="text-sm">
        Latest 100 matching orders. Review every linked child before cancelling
        a shared subscription. Historical payment records remain available.
      </p>
      {orders.map((order) => {
        const marker = adminCancellation(order.metadata);
        return (
          <article
            key={order.id}
            className="space-y-3 rounded-2xl bg-white p-5"
          >
            <h2 className="font-semibold">
              {order.parent.user.firstName} {order.parent.user.lastName} ·{" "}
              {order.orderNumber}
            </h2>
            <p>
              {order.parent.user.email} · {order.gateway}
            </p>
            <ul>
              {order.items.map((item) => (
                <li key={item.id}>
                  {item.enrollment?.student.displayName ||
                    item.enrollment?.student.user.firstName ||
                    "Registration learner"}{" "}
                  · {item.enrollment?.program.title || item.description}
                </li>
              ))}
            </ul>
            <p>
              {marker?.state === "COMPLETE"
                ? marker.mode === "FEE_FREE"
                  ? "Future fee: 0 — fee-free grant recorded"
                  : "Cancelled — future billing stopped"
                : marker
                  ? marker.mode === "FEE_FREE"
                    ? "Fee-free requested — billing verification pending"
                    : "Access cancelled — provider verification pending"
                  : "Review required"}
            </p>
            <Link
              href={`/admin/orders/${order.id}/cancel?intent=fee-free`}
              className="mr-3 inline-block min-h-11 rounded-full border border-green-200 px-4 py-3 font-semibold text-green-800"
            >
              Make fee-free / keep active
            </Link>
            <Link
              className="inline-block min-h-11 rounded-full border border-red-200 px-4 py-3 font-semibold text-red-800"
              href={`/admin/orders/${order.id}/cancel`}
            >
              {marker?.state === "COMPLETE"
                ? marker.mode === "FEE_FREE"
                  ? "Stop course access"
                  : "View cancellation"
                : marker
                  ? "Retry / review cancellation"
                  : "Review and cancel"}
            </Link>
          </article>
        );
      })}
      {!orders.length && <p>No matching orders.</p>}
    </main>
  );
}
