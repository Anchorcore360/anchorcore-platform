// Processing feedback for the organiser: real counts only, no simulated progress.
// Pure functions so they can be tested without a browser.

/** A fresh record of one processing run (from the first queued file until the queue is empty or cancelled). */
export const newRun = () => ({
  prep: { done: 0, failed: 0 }, read: { done: 0, failed: 0 },
  cancelled: false, startedAt: Date.now(),
});

const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);

/**
 * What the floating panel shows while work is running.
 * `preparing` / `reading` are true while one file is actually in progress;
 * `prepQueued` / `readPending` are the files still waiting (reading includes the current one).
 */
export function progressView({ run, prepQueued = 0, preparing = false, unpacking = null, readPending = 0, reading = false, activity = "", file = "", ocrPct = 0 }) {
  if (preparing || (prepQueued && !reading)) {
    const done = run.prep.done, total = done + prepQueued + (preparing ? 1 : 0);
    return view("prepare", "Stage 1 · Preparing", done, total, activity, file);
  }
  if (reading || readPending) {
    const done = run.read.done, total = done + readPending;
    const act = activity && ocrPct > 0 && ocrPct < 100 && /OCR|pass|area/i.test(activity) ? activity + " · " + ocrPct + "%" : activity;
    return view("read", "Stage 2 · Reading", done, total, act, file);
  }
  if (unpacking) return view("unpack", "Stage 1 · Importing", unpacking.done || 0, unpacking.total, "Unpacking " + unpacking.name, unpacking.name);
  return view("prepare", "Finishing", run.prep.done, null, activity, file);
}
function view(stage, title, done, total, activity, file) {
  const known = Number.isFinite(total) && total > 0;
  const pct = known ? Math.min(100, Math.floor((100 * done) / total)) : null;
  return { stage, title, done, total: known ? total : null, pct, count: known ? done + " of " + total + " files" : "Working…", label: activity || "Starting…", file };
}

/** Completion notice once a run ends: completed, cancelled or completed with errors. */
export function summaryOf(run, { pendingPrep = 0, pendingRead = 0, retryable = 0 } = {}) {
  const { prep, read } = run;
  const parts = [];
  if (prep.done > prep.failed) parts.push(plural(prep.done - prep.failed, "file") + " prepared");
  if (read.done > read.failed) parts.push(plural(read.done - read.failed, "document") + " read");
  const failed = prep.failed + read.failed + (run.error ? 1 : 0);
  if (prep.failed + read.failed) parts.push(plural(prep.failed + read.failed, "error"));
  if (run.error) parts.push("stopped: " + run.error);
  const pending = pendingPrep + pendingRead;
  if (run.cancelled && pending) parts.push(pending + " not processed");
  const kind = run.cancelled ? "cancelled" : failed ? "errors" : "completed";
  const title = { cancelled: "Processing cancelled", errors: "Completed with errors", completed: "Processing complete" }[kind];
  return { kind, title, text: parts.join(" · ") || "Nothing was processed", canResume: pending > 0, canRetry: retryable > 0 };
}

