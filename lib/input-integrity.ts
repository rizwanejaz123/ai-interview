/** Heuristics for paste / burst inserts in the live-coding editor. */

export type InputIntegrityFinding = {
  signal: "code_paste" | "suspicious_input";
  message: string;
  metrics: {
    chars: number;
    lines: number;
    question_chars?: number;
  };
};

/** Ignore tiny pastes (single tokens / brackets). */
export const MIN_PASTE_CHARS = 24;
/** Sudden onChange growth without a paste event. */
export const MIN_BURST_CHARS = 100;

export function assessPaste(pasted: string): InputIntegrityFinding | null {
  const text = pasted ?? "";
  const chars = text.length;
  if (chars < MIN_PASTE_CHARS) return null;
  const lines = lineCount(text);
  return {
    signal: "code_paste",
    message: `Pasted ${chars} characters (${lines} line${lines === 1 ? "" : "s"}) into the coding editor`,
    metrics: { chars, lines },
  };
}

/**
 * Detect large inserts that did not come through a paste event
 * (drag-drop, autofill, scripted set, some browser paste paths).
 */
export function assessCodeBurst(
  previous: string,
  next: string,
  options: { viaPaste: boolean },
): InputIntegrityFinding | null {
  if (options.viaPaste) return null;
  const delta = (next ?? "").length - (previous ?? "").length;
  if (delta < MIN_BURST_CHARS) return null;
  const inserted = inferInserted(previous ?? "", next ?? "");
  const lines = lineCount(inserted);
  return {
    signal: "suspicious_input",
    message: `Sudden insert of ${delta} characters into the coding editor (no paste event)`,
    metrics: { chars: delta, lines, question_chars: (next ?? "").length },
  };
}

function lineCount(text: string): number {
  if (!text) return 0;
  return text.replace(/\r\n/g, "\n").split("\n").length;
}

function inferInserted(previous: string, next: string): string {
  if (next.startsWith(previous)) return next.slice(previous.length);
  if (next.endsWith(previous)) return next.slice(0, next.length - previous.length);
  return next;
}
