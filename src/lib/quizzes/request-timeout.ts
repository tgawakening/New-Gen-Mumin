/** AbortSignal.timeout is absent on some older phones and in-app browsers. */
export function quizRequestTimeout(milliseconds: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}
