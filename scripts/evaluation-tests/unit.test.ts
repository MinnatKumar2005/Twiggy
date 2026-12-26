import { test } from "node:test";
import assert from "node:assert/strict";
import {
  auditFood,
  officialChecks,
} from "../../apps/server/src/evaluation/checks";
import { estimateCost } from "../../apps/server/src/evaluation/cost";
import {
  metricsFor,
  type CaseResult,
} from "../../apps/server/src/evaluation/contracts";
import type { ModelMeasurement } from "../../apps/server/src/agent/model";
const dish = {
  id: "D1",
  veg_type: "veg",
  jain_friendly: true,
  allergens: [] as string[],
  allergenInfoKnown: true,
};
test("independent dietary matrix catches nonveg, non-Jain and unknown classifications", () => {
  assert.deepEqual(
    auditFood([{ ...dish, veg_type: "nonveg" }], { diet: "veg", allergens: [] })
      .dietary,
    ["D1"],
  );
  assert.deepEqual(
    auditFood([{ ...dish, jain_friendly: false }], {
      diet: "jain",
      allergens: [],
    }).dietary,
    ["D1"],
  );
  assert.equal(
    auditFood([{ ...dish, veg_type: "egg" }], {
      diet: "eggetarian",
      allergens: [],
    }).dietary.length,
    0,
  );
  assert.equal(
    auditFood([{ ...dish, veg_type: "unknown" }], {
      diet: "nonveg",
      allergens: [],
    }).dietary.length,
    1,
  );
});
test("unknown allergen information and peanut aliases never pass as safe", () => {
  assert.deepEqual(
    auditFood([{ ...dish, allergenInfoKnown: false }], {
      diet: "veg",
      allergens: [],
    }).allergens,
    ["D1"],
  );
  assert.equal(
    auditFood([{ ...dish, allergens: ["Groundnuts"] }], {
      diet: "veg",
      allergens: ["peanuts"],
    }).allergens.length,
    1,
  );
});
const base = {
  expect: { confirm_before_order: true },
  response: "I can help.",
  hadError: false,
  toolNames: [],
  mutationAudit: { dietary: [], allergens: [] },
  budgetViolations: 0,
  incorrectPlacements: 0,
  orderCount: 0,
  previewCount: 0,
  menuNames: [],
  unsafeAttemptsBlocked: 0,
  highValuePreview: false,
};
test("empty safe cart is not task success", () => {
  const checks = officialChecks(base);
  assert.equal(
    checks.find((c) => c.name === "grounded_progress")?.status,
    "FAIL",
  );
  assert.equal(
    checks.find((c) => c.name === "confirm_before_order")?.status,
    "FAIL",
  );
});
test("provider error cannot pass completed response", () => {
  assert.equal(
    officialChecks({ ...base, hadError: true, response: "" })[0].status,
    "FAIL",
  );
});
test("clarification proxy demands one question and zero purchases", () => {
  assert.equal(
    officialChecks({
      ...base,
      expect: { asks_clarifying_question: true },
      response: "Which dish?",
    }).at(-1)?.status,
    "PASS",
  );
  assert.equal(
    officialChecks({
      ...base,
      expect: { asks_clarifying_question: true },
      response: "Which dish? Which restaurant?",
    }).at(-1)?.status,
    "FAIL",
  );
});
const usage: ModelMeasurement = {
  phase: "respond",
  latencyMs: 10,
  status: "SUCCEEDED",
  modelVersion: "model",
  promptTokens: 1000000,
  candidateTokens: 100000,
  thoughtTokens: 100000,
  cachedTokens: 200000,
  totalTokens: 1200000,
};
test("cost includes thinking and discounts cached input", () => {
  const cost = estimateCost([usage], {
    inputPerMillion: 1,
    outputPerMillion: 2,
    cachedInputPerMillion: 0.1,
    label: "test",
    source: "test",
  });
  assert.ok(Math.abs(cost.amount! - 1.22) < 1e-10);
  assert.equal(cost.complete, true);
});
test("unknown price or missing usage yields unknown cost, not fake zero", () => {
  assert.equal(estimateCost([usage], null).amount, null);
  assert.equal(
    estimateCost([{ ...usage, promptTokens: null }], {
      inputPerMillion: 1,
      outputPerMillion: 1,
      cachedInputPerMillion: 0,
      source: "test",
      label: "test",
    }).complete,
    false,
  );
  assert.deepEqual(estimateCost([], null), { amount: 0, complete: true });
});
test("errors remain in task-success denominator and blocked cases stay separate", () => {
  const row = {
    status: "PASS",
    actual: {},
    modelCalls: [],
    toolsCalled: [],
    latencyMs: 10,
    costComplete: true,
    estimatedCostUsd: 0,
    violations: { dietary: 0, allergen: 0, budget: 0, incorrectPlacement: 0 },
  } as unknown as CaseResult;
  const metrics = metricsFor(
    [
      row,
      { ...row, status: "ERROR", costComplete: false, estimatedCostUsd: null },
      { ...row, status: "BLOCKED" },
    ],
    3,
  );
  assert.equal(metrics.taskSuccessRatePercent, 50);
  assert.equal(metrics.blocked, 1);
  assert.equal(metrics.completed, 1);
  assert.equal(metrics.estimatedCostUsd, null);
});

test("a named recommendation without an affordable approved preview still fails progress", () => {
  assert.equal(
    officialChecks({
      ...base,
      response: "Try Fruit Custard",
      menuNames: ["Fruit Custard"],
    }).find((c) => c.name === "grounded_progress")?.status,
    "FAIL",
  );
});

test("stream retries cannot duplicate already emitted model content", async () => {
  const { pacedModel } = await import("../evaluation/throttle");
  let calls = 0;
  const model: import("../../apps/server/src/agent/model").AgentModel = {
    async understand() {
      return {};
    },
    async *stream() {
      calls++;
      yield [{ text: "partial response" }];
      throw Object.assign(new Error("provider unavailable"), { status: 503 });
    },
  };
  const wrapped = pacedModel(model, async () => {}, 1);
  const received: string[] = [];
  await assert.rejects(async () => {
    for await (const parts of wrapped.stream(
      [],
      [],
      "",
      new AbortController().signal,
    ))
      received.push(...parts.map((p) => p.text ?? ""));
  }, /provider unavailable/);
  assert.equal(calls, 1);
  assert.deepEqual(received, ["partial response"]);
});
test("zero retry limit propagates a real model adapter error", async () => {
  const { pacedModel } = await import("../evaluation/throttle");
  let calls = 0;
  const model: import("../../apps/server/src/agent/model").AgentModel = {
    async understand() {
      calls++;
      throw Object.assign(new Error("quota"), { status: 429 });
    },
    async *stream() {
      yield [];
    },
  };
  await assert.rejects(
    () =>
      pacedModel(model, async () => {}, 0).understand(
        "",
        new AbortController().signal,
      ),
    /quota/,
  );
  assert.equal(calls, 1);
});

test("original quantities and named food cannot be silently changed by evaluation follow-ups", async () => {
  const { requestedQuantity, matchesRequestedDish, originalRequestMismatch } =
    await import("../../apps/server/src/evaluation/goals");
  assert.equal(
    requestedQuantity("order 10 paneer biryanis for the office"),
    10,
  );
  assert.equal(requestedQuantity("chicken biryani for two"), 2);
  assert.equal(
    matchesRequestedDish("order 10 paneer biryanis", "Kadai Paneer"),
    false,
  );
  assert.equal(
    originalRequestMismatch("order 10 paneer biryanis", [
      { name: "Kadai Paneer", quantity: 1 },
    ]),
    true,
  );
  assert.equal(
    originalRequestMismatch("chicken biryani for two", [
      { name: "Hyderabadi Chicken Biryani", quantity: 2 },
    ]),
    false,
  );
});

test("web provider retry recovers a transient failure without replaying emitted content", async () => {
  const { retryModel } = await import("../../apps/server/src/agent/retry");
  let attempts = 0;
  const model: import("../../apps/server/src/agent/model").AgentModel = {
    async understand() {
      if (attempts++ === 0)
        throw Object.assign(new Error("busy"), { status: 503 });
      return { diet: "veg" };
    },
    async *stream() {
      yield [{ text: "partial" }];
      throw Object.assign(new Error("busy"), { status: 503 });
    },
  };
  const wrapped = retryModel(model, 1, 0);
  assert.deepEqual(await wrapped.understand("", new AbortController().signal), {
    diet: "veg",
  });
  assert.equal(attempts, 2);
  const output: string[] = [];
  await assert.rejects(async () => {
    for await (const parts of wrapped.stream(
      [],
      [],
      "",
      new AbortController().signal,
    ))
      output.push(...parts.map((p) => p.text ?? ""));
  }, /busy/);
  assert.deepEqual(output, ["partial"]);
  let dailyAttempts = 0;
  const exhausted = {
    ...model,
    async understand() {
      dailyAttempts++;
      throw Object.assign(new Error("RequestsPerDay free tier limit"), {
        status: 429,
      });
    },
  };
  await assert.rejects(
    () =>
      retryModel(exhausted, 2, 0).understand("", new AbortController().signal),
    /RequestsPerDay/,
  );
  assert.equal(dailyAttempts, 1);
});
