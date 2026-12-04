import { charityClassification } from "./charity-policy";
import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { canAccessAdminFinance } from "@/lib/admin/access";
import { getStripeClient } from "./stripe";
import { getAccessToken } from "./paypal";
import { getPayPalBaseUrl } from "./config";
import { adminCancellation } from "./cancellation-policy";
const json = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, Prisma.InputJsonValue>)
    : {};
export async function cancellationPreview(orderId: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      parent: { include: { user: true } },
      items: {
        include: {
          subscription: true,
          enrollment: {
            include: { student: { include: { user: true } }, program: true },
          },
          offer: { include: { programs: true } },
          registrationItem: { include: { registrationStudent: true } },
        },
      },
    },
  });
  if (!order) throw new Error("Order not found.");
  if (charityClassification(order.metadata))
    throw new Error(
      "This order is a separate charitable commitment. Review it through charity administration; no programme cancellation was performed.",
    );
  const targets = order.items.flatMap((item) => {
    const child = item.enrollment?.student;
    const registrationChild = item.registrationItem?.registrationStudent;
    const studentId = child?.id || registrationChild?.studentProfileId;
    if (!studentId) {
      if (order.status === "SUCCEEDED")
        throw new Error(
          "A paid learner is not mapped. Reconcile this order before cancellation.",
        );
      return [];
    }
    const mapped =
      item.offer?.programs.map((program) => program.programId) || [];
    const programs = mapped.length
      ? mapped
      : item.enrollment
        ? [item.enrollment.programId]
        : [];
    if (!programs.length)
      throw new Error(
        "Programme mapping is missing. Nothing has been cancelled.",
      );
    return programs.map((programId) => ({ studentId, programId }));
  });
  const enrollments = targets.length
    ? await db.enrollment.findMany({
        where: { parentId: order.parentId, OR: targets },
        include: { student: { include: { user: true } }, program: true },
      })
    : [];
  const providerIds = [
    ...new Set([
      ...order.items.flatMap((item) =>
        item.subscription?.providerSubscriptionId
          ? [item.subscription.providerSubscriptionId]
          : [],
      ),
      ...(typeof json(order.metadata).subscriptionId === "string"
        ? [String(json(order.metadata).subscriptionId)]
        : []),
      ...(order.gateway === "PAYPAL" &&
      order.providerReference?.startsWith("I-")
        ? [order.providerReference]
        : []),
    ]),
  ];
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        id: order.id,
        at: order.updatedAt,
        targets: enrollments.map((row) => row.id).sort(),
        providerIds: providerIds.slice().sort(),
      }),
    )
    .digest("hex");
  return { order, enrollments, providerIds, fingerprint };
}
/** Cancels billing immediately, with no new invoice, proration or refund. */
export async function stopOrderProvider(
  orderId: string,
  gateway: string,
  providerId: string,
) {
  if (gateway === "STRIPE") {
    const stripe = getStripeClient();
    const sub = await stripe.subscriptions.retrieve(providerId);
    if (sub.metadata.orderId !== orderId)
      throw new Error(
        "Stripe subscription ownership does not match this order.",
      );
    if (sub.status !== "canceled")
      await stripe.subscriptions.cancel(providerId, {
        invoice_now: false,
        prorate: false,
      });
    if ((await stripe.subscriptions.retrieve(providerId)).status !== "canceled")
      throw new Error(
        "Stripe has not confirmed cancellation. Retry; future deductions are not yet confirmed stopped.",
      );
  } else if (gateway === "PAYPAL") {
    const token = await getAccessToken();
    const url = `${getPayPalBaseUrl()}/v1/billing/subscriptions/${encodeURIComponent(providerId)}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const read = async () => {
      const response = await fetch(url, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok)
        throw new Error("Could not verify the PayPal subscription.");
      return response.json() as Promise<{ custom_id?: string; status: string }>;
    };
    const sub = await read();
    if (sub.custom_id !== orderId)
      throw new Error(
        "PayPal subscription ownership does not match this order.",
      );
    if (!["CANCELLED", "EXPIRED"].includes(sub.status)) {
      const response = await fetch(url + "/cancel", {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          reason:
            "Programme enrolment cancelled by an authorised administrator",
        }),
      });
      if (!response.ok)
        throw new Error(
          "PayPal cancellation failed. Retry; deductions are not yet confirmed stopped.",
        );
    }
    if (!["CANCELLED", "EXPIRED"].includes((await read()).status))
      throw new Error("PayPal has not confirmed cancellation.");
  } else throw new Error("Unsupported automatic billing provider.");
}
export async function cancelAdminOrder(
  orderId: string,
  fingerprint: string,
  actor: string,
  reason: string,
  mode: "CANCEL" | "FEE_FREE" = "CANCEL",
) {
  if (!(await canAccessAdminFinance(actor)))
    throw new Error("Finance administrator access required.");
  if (!reason.trim() || reason.length > 500)
    throw new Error("Enter a short reason for cancellation.");
  const preview = await cancellationPreview(orderId);
  const { order, enrollments, providerIds } = preview;
  if (preview.fingerprint !== fingerprint)
    throw new Error(
      "This family/order changed. Refresh and review the affected children again.",
    );
  const previous = adminCancellation(order.metadata);
  if (
    previous?.state === "COMPLETE" &&
    (previous.mode || "CANCEL") === mode &&
    (mode !== "FEE_FREE" ||
      enrollments.every(
        (row) => row.status === "ACTIVE" && row.scholarshipPercent === 100,
      ))
  )
    return;
  if (mode === "FEE_FREE") {
    if (!enrollments.length)
      throw new Error(
        "No mapped enrolments are available for a fee-free grant.",
      );
    const related = await db.orderItem.findMany({
      where: {
        orderId: { not: order.id },
        order: {
          parentId: order.parentId,
          status: "SUCCEEDED",
          gateway: { in: ["STRIPE", "PAYPAL"] },
        },
        OR: [
          { enrollmentId: { in: enrollments.map((row) => row.id) } },
          {
            registrationItem: {
              registrationStudent: {
                studentProfileId: {
                  in: enrollments.map((row) => row.studentId),
                },
              },
              offer: {
                programs: {
                  some: {
                    programId: { in: enrollments.map((row) => row.programId) },
                  },
                },
              },
            },
          },
        ],
      },
      include: { order: true },
    });
    if (
      related.some(
        (item) => adminCancellation(item.order.metadata)?.state !== "COMPLETE",
      )
    )
      throw new Error(
        "Another automatic-payment order may bill these programmes. Review its subscription first; no fee-free grant was applied.",
      );
  }
  // Fail closed when an automatic merchant may still be billing but its mapping is absent.
  let noRecurringBillingVerified = false;
  if (
    order.gateway === "STRIPE" &&
    !providerIds.length &&
    order.providerReference?.startsWith("cs_")
  ) {
    const stripe = getStripeClient();
    const session = await stripe.checkout.sessions.retrieve(
      order.providerReference,
    );
    if (
      session.metadata?.orderId !== order.id &&
      session.client_reference_id !== order.id
    )
      throw new Error("Stripe checkout ownership mismatch.");
    if (session.subscription)
      providerIds.push(
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription.id,
      );
    else if (session.status === "open") {
      await stripe.checkout.sessions.expire(session.id);
      if (
        (await stripe.checkout.sessions.retrieve(session.id)).status !==
        "expired"
      )
        throw new Error("Stripe checkout closure is not confirmed.");
      noRecurringBillingVerified = true;
    } else if (session.status === "expired" || session.mode === "payment")
      noRecurringBillingVerified = true;
  }
  if (
    ["STRIPE", "PAYPAL"].includes(order.gateway) &&
    !providerIds.length &&
    !noRecurringBillingVerified
  )
    throw new Error(
      "No verified subscription mapping is stored. Reconcile the provider subscription before cancelling this order.",
    );
  const requestedAt =
    previous && (previous.mode || "CANCEL") === mode
      ? previous.requestedAt
      : new Date().toISOString();
  const marker = {
    state: "REQUESTED",
    mode,
    requestedAt,
    actor,
    reason: reason.trim(),
  };
  await db.$transaction(async (tx) => {
    const changed = await tx.order.updateMany({
      where: { id: order.id, updatedAt: order.updatedAt },
      data: {
        metadata: {
          ...json(order.metadata),
          adminCancellation: marker,
          ...(previous && (previous.mode || "CANCEL") !== mode
            ? {
                adminBillingHistory: [
                  ...(Array.isArray(json(order.metadata).adminBillingHistory)
                    ? (json(order.metadata)
                        .adminBillingHistory as Prisma.InputJsonValue[])
                    : []),
                  JSON.parse(JSON.stringify(previous)) as Prisma.InputJsonValue,
                ],
              }
            : {}),
        },
      },
    });
    if (!changed.count)
      throw new Error("Order changed. Reload before cancellation.");
    // Local access stops even if the provider is temporarily unavailable. The UI
    // continues to show billing pending until the provider confirms the stop.
    if (mode === "CANCEL") {
      await tx.enrollment.updateMany({
        where: {
          id: { in: enrollments.map((row) => row.id) },
          parentId: order.parentId,
        },
        data: { status: "CANCELLED" },
      });
      if (order.registrationId)
        await tx.registration.update({
          where: { id: order.registrationId },
          data: { status: "CANCELLED" },
        });
    }
    const records = await tx.monthlyPaymentRecord.findMany({
      where: {
        OR: [
          { orderItemId: { in: order.items.map((item) => item.id) } },
          { enrollmentId: { in: enrollments.map((row) => row.id) } },
        ],
        status: { in: ["PENDING", "FAILED"] },
      },
      select: { id: true },
    });
    await tx.monthlyPaymentRecord.updateMany({
      where: { id: { in: records.map((row) => row.id) } },
      data: {
        status: "CANCELLED",
        adminNote: `Admin ${mode === "FEE_FREE" ? "fee waiver" : "cancellation"} by ${actor}: ${reason.trim()}`,
      },
    });
    await tx.billingEmailJob.updateMany({
      where: {
        recordId: { in: records.map((row) => row.id) },
        kind: { in: ["MANUAL", "FAILURE"] },
        status: { in: ["PENDING", "PROCESSING"] },
      },
      data: { status: "CANCELLED", lockToken: null, lockedUntil: null },
    });
    if (mode === "CANCEL") {
      for (const row of enrollments) {
        await tx.teacherStudentRoster.deleteMany({
          where: { studentId: row.studentId, programId: row.programId },
        });
        await tx.classScheduleRoster.deleteMany({
          where: {
            studentId: row.studentId,
            schedule: { programId: row.programId },
          },
        });
      }
    }
  });
  for (const id of providerIds)
    await stopOrderProvider(order.id, order.gateway, id);
  await db.$transaction(async (tx) => {
    const latest = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
    });
    await tx.subscription.updateMany({
      where: { orderItemId: { in: order.items.map((item) => item.id) } },
      data: {
        status: "CANCELLED",
        cancelAtPeriodEnd: false,
        cancelledAt: new Date(),
      },
    });
    await tx.order.update({
      where: { id: order.id },
      data: {
        metadata: {
          ...json(latest.metadata),
          adminCancellation: {
            ...marker,
            state: "COMPLETE",
            completedAt: new Date().toISOString(),
            providerIds,
            enrollmentIds: enrollments.map((row) => row.id),
          },
        },
      },
    });
    if (mode === "FEE_FREE") {
      await tx.enrollment.updateMany({
        where: {
          id: { in: enrollments.map((row) => row.id) },
          parentId: order.parentId,
        },
        data: { status: "ACTIVE", scholarshipPercent: 100 },
      });
      if (order.registrationId)
        await tx.registration.update({
          where: { id: order.registrationId },
          data: { status: "CONVERTED" },
        });
    }
    const recipients = [
      ...new Set([
        order.parent.userId,
        ...enrollments.map((row) => row.student.userId),
      ]),
    ];
    await tx.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        title:
          mode === "FEE_FREE"
            ? "Fee-free programme access confirmed"
            : "Programme enrolment cancelled",
        body:
          mode === "FEE_FREE"
            ? "TGA has approved fee-free access to the programmes on order " +
              order.orderNumber +
              ". Your enrolment is active and future billing for this order is stopped."
            : "The programme enrolments on order " +
              order.orderNumber +
              " have been cancelled. Future billing for this order is stopped. Contact TGA if you need help.",
        href: userId === order.parent.userId ? "/parent" : "/student",
      })),
    });
  });
}
