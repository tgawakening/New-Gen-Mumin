const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("typescript");
function load(file, deps = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      require: (id) => (id in deps ? deps[id] : require(id)),
      Date,
      JSON,
      Map,
      Set,
      AbortSignal,
      fetch: deps.fetch,
      Response,
    },
  );
  return exports;
}
const policy = load("src/lib/payments/cancellation-policy.ts");
function fixture({
  gateway = "STRIPE",
  allowed = true,
  wrongOwner = false,
  failProvider = false,
} = {}) {
  const students = ["a", "b"].map((id) => ({
    id,
    displayName: "Learner " + id,
    userId: "u-" + id,
    user: { firstName: "Learner", lastName: id },
  }));
  const enrollments = students.map((student) => ({
    id: "e-" + student.id,
    studentId: student.id,
    parentId: "parent",
    programId: "programme",
    status: "ACTIVE",
    student,
    program: { title: "Seerah" },
  }));
  const order = {
    id: "order",
    orderNumber: "TEST-ORDER",
    parentId: "parent",
    registrationId: "registration",
    gateway,
    status: "SUCCEEDED",
    paidAt: new Date(),
    metadata: { subscriptionId: gateway === "BANK_TRANSFER" ? null : "sub" },
    updatedAt: new Date("2026-12-01"),
    parent: {
      userId: "parent-user",
      user: {
        firstName: "Synthetic",
        lastName: "Parent",
        email: "parent@example.test",
      },
    },
    items: enrollments.map((row) => ({
      id: "item-" + row.id,
      enrollment: row,
      offer: { programs: [{ programId: "programme" }] },
      subscription:
        gateway === "BANK_TRANSFER" ? null : { providerSubscriptionId: "sub" },
    })),
  };
  const state = {
    order,
    enrollments,
    registration: { status: "PAID" },
    subscription: { status: "ACTIVE" },
    monthly: { status: "PENDING" },
    mail: { status: "PENDING" },
    rosters: 2,
    notifications: [],
    remote: "active",
    providerCalls: 0,
    failProvider,
  };
  const db = {
    orderItem: { findMany: async () => state.otherBilling || [] },
    order: {
      findUnique: async () => order,
      findUniqueOrThrow: async () => order,
      updateMany: async ({ where, data }) => {
        if (+where.updatedAt !== +order.updatedAt) return { count: 0 };
        Object.assign(order, data);
        order.updatedAt = new Date(+order.updatedAt + 1);
        return { count: 1 };
      },
      update: async ({ data }) => {
        Object.assign(order, data);
        return order;
      },
    },
    enrollment: {
      findMany: async ({ where }) => {
        assert.equal(where.parentId, "parent");
        return enrollments;
      },
      updateMany: async ({ data }) => {
        enrollments.forEach((row) => Object.assign(row, data));
        return { count: 2 };
      },
    },
    registration: {
      update: async ({ data }) => Object.assign(state.registration, data),
    },
    monthlyPaymentRecord: {
      findMany: async () => [{ id: "monthly" }],
      updateMany: async ({ data }) => Object.assign(state.monthly, data),
    },
    billingEmailJob: {
      updateMany: async ({ data }) => Object.assign(state.mail, data),
    },
    teacherStudentRoster: { deleteMany: async () => state.rosters-- },
    classScheduleRoster: { deleteMany: async () => {} },
    subscription: {
      updateMany: async ({ data }) => Object.assign(state.subscription, data),
    },
    notification: {
      createMany: async ({ data }) => state.notifications.push(...data),
    },
  };
  db.$transaction = async (fn) => fn(db);
  const stripe = {
    subscriptions: {
      retrieve: async () => ({
        metadata: { orderId: wrongOwner ? "wrong" : "order" },
        status: state.remote,
      }),
      cancel: async (_id, options) => {
        assert.equal(options.invoice_now, false);
        assert.equal(options.prorate, false);
        state.providerCalls++;
        if (state.failProvider) throw Error("Provider outage");
        state.remote = "canceled";
      },
    },
  };
  const api = load("src/lib/payments/admin-cancellation.ts", {
    "server-only": {},
    "@/lib/db": { db },
    "@/lib/admin/access": { canAccessAdminFinance: async () => allowed },
    "./stripe": { getStripeClient: () => stripe },
    "./paypal": { getAccessToken: async () => "synthetic" },
    "./config": { getPayPalBaseUrl: () => "https://paypal.example.test" },
    "./charity-policy": { charityClassification: () => null },
    "./cancellation-policy": policy,
    fetch: async (url, options) => {
      if (options?.method === "POST") {
        state.remote = "CANCELLED";
        return new Response(null, { status: 204 });
      }
      return Response.json({
        custom_id: wrongOwner ? "wrong" : "order",
        status: state.remote === "canceled" ? "CANCELLED" : state.remote,
      });
    },
  });
  return {
    state,
    api,
    run: async () =>
      api.cancelAdminOrder(
        "order",
        (await api.cancellationPreview("order")).fingerprint,
        "admin",
        "Requested by family",
      ),
  };
}
test("shared family preview lists both children; cancellation stops billing, access, rosters and unpaid reminders while retaining paid order", async () => {
  const f = fixture();
  const p = await f.api.cancellationPreview("order");
  assert.equal(p.enrollments.length, 2);
  await f.run();
  assert.equal(f.state.remote, "canceled");
  assert.equal(f.state.subscription.status, "CANCELLED");
  assert.ok(f.state.enrollments.every((row) => row.status === "CANCELLED"));
  assert.equal(f.state.registration.status, "CANCELLED");
  assert.equal(f.state.monthly.status, "CANCELLED");
  assert.equal(f.state.mail.status, "CANCELLED");
  assert.equal(f.state.rosters, 0);
  assert.equal(f.state.order.status, "SUCCEEDED");
  assert.ok(f.state.order.paidAt);
  assert.equal(
    policy.adminCancellation(f.state.order.metadata).state,
    "COMPLETE",
  );
  assert.equal(f.state.notifications.length, 3);
  await f.run();
  assert.equal(f.state.providerCalls, 1);
});
test("provider failure stays requested, not complete, and retry safely finishes", async () => {
  const f = fixture({ failProvider: true });
  await assert.rejects(f.run(), /outage/);
  assert.equal(
    policy.adminCancellation(f.state.order.metadata).state,
    "REQUESTED",
  );
  assert.equal(f.state.remote, "active");
  assert.ok(f.state.enrollments.every((row) => row.status === "CANCELLED"));
  f.state.failProvider = false;
  await f.run();
  assert.equal(
    policy.adminCancellation(f.state.order.metadata).state,
    "COMPLETE",
  );
});
test("manual orders cancel without invoking a provider; no refund or paid history rewrite", async () => {
  const f = fixture({ gateway: "BANK_TRANSFER" });
  await f.run();
  assert.equal(f.state.providerCalls, 0);
  assert.equal(f.state.order.status, "SUCCEEDED");
  assert.equal(f.state.monthly.status, "CANCELLED");
});
test("unauthorised admin and stale confirmation cannot change any records", async () => {
  const f = fixture({ allowed: false });
  await assert.rejects(f.run(), /Finance/);
  assert.equal(f.state.enrollments[0].status, "ACTIVE");
  const g = fixture();
  await assert.rejects(
    g.api.cancelAdminOrder("order", "outdated", "admin", "Reason"),
    /changed/,
  );
  assert.equal(g.state.enrollments[0].status, "ACTIVE");
});
test("Stripe and PayPal ownership mismatch never cancels the unrelated subscription", async () => {
  for (const gateway of ["STRIPE", "PAYPAL"]) {
    const f = fixture({ gateway, wrongOwner: true });
    await assert.rejects(f.run(), /ownership/);
    assert.equal(f.state.providerCalls, 0);
    assert.notEqual(
      policy.adminCancellation(f.state.order.metadata).state,
      "COMPLETE",
    );
  }
});
test("cancelled enrolments cannot be reactivated by paid-registration repair", () => {
  const source = fs.readFileSync("src/lib/enrollment/access.ts", "utf8"),
    ast = ts.createSourceFile("a.ts", source, ts.ScriptTarget.Latest, true);
  const node = ast.statements.find(
    (n) =>
      ts.isFunctionDeclaration(n) && n.name?.text === "chooseEnrollmentStatus",
  );
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      node.getText(ast) + "\nexports.run=chooseEnrollmentStatus;",
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    { exports, STATUS_RANK: { ACTIVE: 2, CANCELLED: -1, PENDING: 0 } },
  );
  assert.equal(exports.run("CANCELLED", "ACTIVE"), "CANCELLED");
  assert.equal(exports.run("PENDING", "ACTIVE"), "ACTIVE");
  assert.match(source, /FOR UPDATE/);
  assert.match(source, /adminCancellation\(order\?\.metadata\)/);
});
test("verified PayPal cancellation completes without a charge or refund", async () => {
  const f = fixture({ gateway: "PAYPAL" });
  await f.run();
  assert.equal(f.state.remote, "CANCELLED");
  assert.equal(
    policy.adminCancellation(f.state.order.metadata).state,
    "COMPLETE",
  );
  assert.equal(f.state.order.status, "SUCCEEDED");
});
test("late successful checkout keeps cancellation metadata, does not mark registration paid and immediately stops its subscription", async () => {
  const order = {
    id: "order",
    status: "SUCCEEDED",
    parentId: "parent",
    registrationId: "r",
    providerReference: "old",
    paidAt: new Date(),
    metadata: {
      adminCancellation: {
        state: "COMPLETE",
        actor: "admin",
        reason: "Requested",
        requestedAt: new Date().toISOString(),
      },
    },
    items: [{ id: "item" }],
    payments: [
      {
        id: "payment",
        status: "SUCCEEDED",
        gateway: "STRIPE",
        paidAt: new Date(),
      },
    ],
  };
  let registrationQuery,
    subscriptionState,
    stops = 0,
    emails = 0;
  const db = {
    order: {
      findUnique: async () => order,
      findUniqueOrThrow: async () => order,
      update: async ({ data }) => Object.assign(order, data),
    },
    paymentTransaction: { update: async () => {} },
    registration: {
      updateMany: async ({ where }) => {
        registrationQuery = where;
      },
    },
    subscription: {
      upsert: async ({ update }) => {
        subscriptionState = update.status;
      },
      updateMany: async () => {},
    },
    $queryRaw: async () => [],
  };
  db.$transaction = async (f) => f(db);
  const svc = load("src/lib/payments/fulfillment.ts", {
    "@/lib/db": { db },
    "@/lib/payments/charity-policy": { charityClassification: () => null },
    "./cancellation-policy": policy,
    "./admin-cancellation": {
      stopOrderProvider: async () => {
        stops++;
      },
    },
    "@prisma/client": { Prisma: {} },
    "@/lib/email/notifications": {
      sendAdminPaymentCompletedEmail: async () => emails++,
      sendDashboardUnlockedEmail: async () => emails++,
      sendPaymentCompletedEmail: async () => emails++,
    },
    "@/lib/enrollment/access": { activateOrderEnrollments: async () => {} },
    "@/lib/payments/stripe": {},
  });
  await svc.markOrderPaid("order", {
    subscriptionId: "sub",
    gateway: "STRIPE",
  });
  assert.equal(order.metadata.adminCancellation.state, "COMPLETE");
  assert.equal(subscriptionState, "CANCELLED");
  assert.equal(registrationQuery.status.not, "CANCELLED");
  assert.ok(stops > 0);
  assert.equal(emails, 0);
});
test("fee-free stops billing but preserves enrolments, rosters and paid history", async () => {
  const f = fixture();
  const p = await f.api.cancellationPreview("order");
  await f.api.cancelAdminOrder(
    "order",
    p.fingerprint,
    "admin",
    "Approved fee waiver",
    "FEE_FREE",
  );
  assert.equal(f.state.remote, "canceled");
  assert.equal(f.state.subscription.status, "CANCELLED");
  assert.ok(
    f.state.enrollments.every(
      (row) => row.status === "ACTIVE" && row.scholarshipPercent === 100,
    ),
  );
  assert.equal(f.state.rosters, 2);
  assert.equal(f.state.order.status, "SUCCEEDED");
  assert.equal(f.state.registration.status, "CONVERTED");
  const grant = policy.adminCancellation(f.state.order.metadata);
  assert.equal(grant.mode, "FEE_FREE");
  assert.equal(grant.state, "COMPLETE");
  assert.equal(grant.enrollmentIds.length, 2);
  const next = await f.api.cancellationPreview("order");
  await f.api.cancelAdminOrder(
    "order",
    next.fingerprint,
    "admin",
    "Approved fee waiver",
    "FEE_FREE",
  );
  assert.equal(f.state.providerCalls, 1);
});
test("failed fee-free provider verification keeps existing access and never claims a completed waiver", async () => {
  const f = fixture({ failProvider: true });
  const p = await f.api.cancellationPreview("order");
  await assert.rejects(
    f.api.cancelAdminOrder(
      "order",
      p.fingerprint,
      "admin",
      "Approved waiver",
      "FEE_FREE",
    ),
    /outage/,
  );
  assert.ok(
    f.state.enrollments.every(
      (row) => row.status === "ACTIVE" && !row.scholarshipPercent,
    ),
  );
  assert.equal(f.state.rosters, 2);
  assert.equal(
    policy.adminCancellation(f.state.order.metadata).state,
    "REQUESTED",
  );
});
test("a fee-free grant can explicitly reactivate previously cancelled access without restarting billing", async () => {
  const f = fixture({ gateway: "BANK_TRANSFER" });
  await f.run();
  const p = await f.api.cancellationPreview("order");
  await f.api.cancelAdminOrder(
    "order",
    p.fingerprint,
    "admin",
    "Approved fee-free reinstatement",
    "FEE_FREE",
  );
  assert.ok(f.state.enrollments.every((row) => row.status === "ACTIVE"));
  assert.equal(f.state.order.status, "SUCCEEDED");
  assert.equal(
    policy.adminCancellation(f.state.order.metadata).mode,
    "FEE_FREE",
  );
});
test("fee-free refuses an unverified second billing order before altering access or billing", async () => {
  const f = fixture();
  f.state.otherBilling = [{ order: { metadata: {} } }];
  const p = await f.api.cancellationPreview("order");
  await assert.rejects(
    f.api.cancelAdminOrder(
      "order",
      p.fingerprint,
      "admin",
      "Waiver",
      "FEE_FREE",
    ),
    /Another automatic-payment order/,
  );
  assert.equal(f.state.providerCalls, 0);
  assert.ok(!policy.adminCancellation(f.state.order.metadata));
  assert.ok(f.state.enrollments.every((row) => !row.scholarshipPercent));
});
test("fee-free suppresses older duplicate manual billing while historical payment allocation remains intact", async () => {
  const student = {
    id: "student",
    user: { firstName: "Synthetic", lastName: "Learner" },
    enrollments: [{ programId: "program", status: "ACTIVE" }],
  };
  const items = ["waived", "older"].map((id) => ({
    id,
    description: "Programme",
    totalAmount: 100,
    enrollment: { student, programId: "program" },
    offer: { programs: [{ programId: "program" }], title: "Programme" },
    order: {
      id,
      totalAmount: 100,
      gateway: "BANK_TRANSFER",
      items: [{ id, totalAmount: 100 }],
      metadata:
        id === "waived"
          ? {
              adminCancellation: {
                state: "COMPLETE",
                mode: "FEE_FREE",
                requestedAt: "test",
                actor: "admin",
                reason: "Waiver",
              },
            }
          : {},
    },
  }));
  const api = load("src/lib/payments/billing-targets.ts", {
    "server-only": {},
    "./cancellation-policy": policy,
    "@/lib/db": {
      db: {
        orderItem: {
          findMany: async ({ where }) =>
            where.orderId
              ? items.filter((item) => item.order.id === where.orderId)
              : items,
        },
      },
    },
    "@/lib/payments/charity-policy": { charityClassification: () => null },
    "@/lib/payments/billing-policy": { allocateAmount: (amount) => [amount] },
  });
  assert.equal((await api.getBillingTargets()).length, 0);
  assert.equal(
    (await api.getBillingTargets(undefined, "waived"))[0].amount,
    100,
  );
});
test("stopped billing blocks a fresh checkout before registration writes or provider calls", async () => {
  for (const mode of ["CANCEL", "FEE_FREE"])
    for (const state of ["REQUESTED", "COMPLETE"]) {
      let reads = 0;
      const tx = {
        $queryRaw: async () => [
          { metadata: { adminCancellation: { state, mode } } },
        ],
        registration: {
          findUnique: async () => {
            reads++;
            return null;
          },
        },
      };
      const svc = load("src/lib/registration/payment-service.ts", {
        "node:crypto": require("node:crypto"),
        "@/lib/payments/cancellation-policy": policy,
        "@/lib/db": { db: { $transaction: async (fn) => fn(tx) } },
        "@/lib/enrollment/access": {},
        "@/lib/payments/config": {},
        "@/lib/payments/fulfillment": {},
        "@/lib/payments/paypal": {},
        "@/lib/payments/stripe": {},
        "@/lib/registration/catalog": {},
      });
      await assert.rejects(
        svc.createCheckoutDraft("registration", {}),
        /Billing.*stopped/,
      );
      assert.equal(reads, 0);
    }
});
