import { db } from "@/lib/db";
import { adminCancellation } from "@/lib/payments/cancellation-policy";
/** Called only with the learner already authorised by the family dashboard. */
export async function FeeFreeAccessNotice({
  studentId,
}: {
  studentId: string;
}) {
  const rows = await db.enrollment.findMany({
    where: { studentId, status: "ACTIVE", scholarshipPercent: 100 },
    include: { program: { select: { title: true } } },
  });
  if (!rows.length) return null;
  const orders = await db.order.findMany({
    where: {
      items: {
        some: {
          OR: [
            { enrollment: { studentId } },
            {
              registrationItem: {
                registrationStudent: { studentProfileId: studentId },
              },
            },
          ],
        },
      },
    },
    select: { metadata: true },
  });
  const grants = orders
    .map((order) => adminCancellation(order.metadata))
    .filter(
      (grant) => grant?.mode === "FEE_FREE" && grant.state === "COMPLETE",
    );
  const programmes = rows.filter((row) =>
    grants.some((grant) => grant?.enrollmentIds?.includes(row.id)),
  );
  if (!programmes.length) return null;
  return (
    <aside className="my-4 rounded-2xl border border-green-200 bg-green-50 p-4 text-sm text-green-900">
      <h2 className="font-semibold">Fee-free enrolment active</h2>
      <p>
        {programmes.map((row) => row.program.title).join(", ")} · Future fee: 0.
        Billing for the approved fee-free order is stopped. Other programmes may
        have separate fees.
      </p>
    </aside>
  );
}
