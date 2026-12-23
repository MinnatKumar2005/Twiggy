import { config } from "dotenv";
config({ path: "packages/database/.env", quiet: true });
config({ path: "apps/web/.env.local", quiet: true });
const { db } = await import("../packages/database/src/index");
const { runSimulatorTick } = await import("../apps/server/src/order-simulator");
const { commercePolicy } = await import("../apps/server/src/commerce-policy");
const policy = commercePolicy();
if (!policy.simulatorEnabled) {
  console.error(
    "Set ORDER_SIMULATOR_ENABLED=true in apps/web/.env.local to enable simulated order progress.",
  );
  process.exitCode = 1;
} else {
  let stop = false;
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => {
      stop = true;
    });
  do {
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        ...(await runSimulatorTick()),
      }),
    );
    if (process.argv.includes("--once") || stop) break;
    await new Promise((resolve) => setTimeout(resolve, policy.simulatorPollMs));
  } while (!stop);
}
await db.$disconnect();
