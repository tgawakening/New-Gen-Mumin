import "server-only";
import { db } from "@/lib/db";
let current: { until: number; result: Promise<boolean> } | undefined;

/** A short single-flight probe avoids exhausting the pool when a monitor retries. */
export function databaseReadiness(timeoutMs = 3000): Promise<boolean> {
  if (current && current.until > Date.now()) return current.result;
  let timer: ReturnType<typeof setTimeout>;
  const result = Promise.race([
    Promise.resolve().then(() => db.$queryRaw`SELECT 1`).then(() => true, () => false),
    new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
  ]).finally(() => { clearTimeout(timer); if (current?.result === result) current.until = Date.now() + 2000; });
  current = { until: Infinity, result };
  return result;
}
