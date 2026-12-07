import type { IntegrityFlag } from "@/lib/vetting";

/** Nominal detector check-in. A pause this long is the beat, not an outage. */
const DEFAULT_HEARTBEAT_S = 15;
/**
 * Same rule as the API: silence counts as a gap only after a missed beat
 * (longer than 1.5× the expected interval). Older reports flagged anything
 * over 15s, which is the check-in itself.
 */
const HEARTBEAT_GAP_FACTOR = 1.5;

const SEVERITY_RANK = { high: 0, medium: 1, low: 2, info: 3 } as const;

export type IntegritySeverity = keyof typeof SEVERITY_RANK;

export type CheatingRiskLevel = "low" | "possible" | "elevated" | "high";

export type IntegrityActivityItem = {
  key: string;
  severity: IntegritySeverity;
  title: string;
  detail: string;
};

export type IntegrityReview = {
  risk: {
    level: CheatingRiskLevel;
    label: string;
    summary: string;
  };
  activity: IntegrityActivityItem[];
  monitoring: string | null;
};

const SIGNAL_TITLE: Record<string, string> = {
  multiple_faces: "More than one face",
  external_help: "External help",
  code_paste: "Pasted code",
  suspicious_input: "Sudden code insert",
  tab_hidden: "Left the interview tab",
  window_blur: "Left the interview window",
  no_face: "No face in frame",
  head_turn: "Head turned away",
  gaze_away: "Looked away",
  screenshare_stopped: "Screen share stopped",
  resume_mismatch: "Resume doesn't match what they said",
  unmonitored: "Detector went quiet",
  detector_heartbeat: "Detector heartbeat",
};

export function reviewIntegrity(flags: IntegrityFlag[]): IntegrityReview {
  const heartbeats = flags.filter(isHeartbeatRecord);
  const interval = heartbeatInterval(heartbeats);
  const activity = flags.flatMap((flag, index) => {
    const item = toActivity(flag, index, interval);
    return item ? [item] : [];
  });
  activity.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  return {
    risk: cheatingRisk(activity, heartbeats.length > 0, interval),
    activity,
    monitoring: monitoringLine(heartbeats, interval),
  };
}

export function signalTitle(signal: string): string {
  return SIGNAL_TITLE[signal] ?? signal.replaceAll("_", " ");
}

function toActivity(
  flag: IntegrityFlag,
  index: number,
  interval: number,
): IntegrityActivityItem | null {
  if (isHeartbeatRecord(flag)) {
    const pause = pauseSeconds(flag);
    if (pause == null || pause <= interval * HEARTBEAT_GAP_FACTOR) return null;
    return {
      key: `heartbeat-gap-${index}`,
      severity: "medium",
      title: "Detector went quiet",
      detail: quietDetail(pause, interval),
    };
  }
  const severity = asSeverity(flag.severity);
  return {
    key: `${flag.signal}-${index}`,
    severity,
    title: signalTitle(flag.signal),
    detail: flag.rationale.trim() || signalTitle(flag.signal),
  };
}

function cheatingRisk(
  activity: IntegrityActivityItem[],
  sawHeartbeat: boolean,
  interval: number,
): IntegrityReview["risk"] {
  const highs = activity.filter((item) => item.severity === "high");
  const mediums = activity.filter((item) => item.severity === "medium");
  const lows = activity.filter((item) => item.severity === "low");
  const infos = activity.filter((item) => item.severity === "info");
  if (highs.length > 0) {
    return {
      level: "high",
      label: "High chance of cheating",
      summary: `Strong signals: ${phraseList(highs)}. These are the patterns most associated with outside help.`,
    };
  }
  if (mediums.length > 0) {
    return {
      level: "elevated",
      label: "Elevated chance of cheating",
      summary: `Sustained signals: ${phraseList(mediums)}. Worth a close look, short of a clear high-severity event.`,
    };
  }
  if (lows.length > 0) {
    return {
      level: "possible",
      label: "Some chance of cheating",
      summary: `Only brief signals: ${phraseList(lows)}. These show up in ordinary interviews.`,
    };
  }
  if (infos.length > 0) {
    return {
      level: "low",
      label: "Low chance of cheating",
      summary: `Nothing sustained. Brief signals only: ${phraseList(infos)}.`,
    };
  }
  const heartbeat = sawHeartbeat
    ? ` Heartbeat pauses near ${Math.round(interval)}s are the normal check-in, not a gap.`
    : "";
  return {
    level: "low",
    label: "Low chance of cheating",
    summary: `No concerning activity in this session.${heartbeat}`,
  };
}

function monitoringLine(heartbeats: IntegrityFlag[], interval: number): string | null {
  if (heartbeats.length === 0) return null;
  const rounded = Math.round(interval);
  const missed = heartbeats.filter((flag) => {
    const pause = pauseSeconds(flag);
    return pause != null && pause > interval * HEARTBEAT_GAP_FACTOR;
  });
  const onSchedule = heartbeats.length - missed.length;
  const checkIns = `${onSchedule} on-schedule check-in${onSchedule === 1 ? "" : "s"}`;
  if (missed.length === 0) {
    const longest = Math.max(0, ...heartbeats.map((flag) => pauseSeconds(flag) ?? 0));
    if (longest <= 0) {
      return `Heartbeat: ${checkIns} on a ${rounded}s cadence.`;
    }
    return `Heartbeat: ${checkIns}. Longest pause was ${Math.round(longest)}s, in line with the ${rounded}s check-in — not a monitoring gap.`;
  }
  const longestMiss = Math.max(...missed.map((flag) => pauseSeconds(flag) ?? 0));
  const stretch = missed.length === 1 ? "quiet stretch" : "quiet stretches";
  const verb = missed.length === 1 ? "is" : "are";
  return `Heartbeat: ${checkIns}. ${missed.length} ${stretch} (longest ${Math.round(longestMiss)}s) ${verb} listed under medium.`;
}

function phraseList(items: IntegrityActivityItem[]): string {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.title, (counts.get(item.title) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([title, count]) => {
      const text = title.charAt(0).toLowerCase() + title.slice(1);
      return count > 1 ? `${text} ×${count}` : text;
    })
    .join(", ");
}

function quietDetail(pause: number, interval: number): string {
  return `No detector check-in for ${Math.round(pause)}s. Check-ins are expected about every ${Math.round(interval)}s, so this is a missed stretch, not a normal heartbeat.`;
}

function isHeartbeatRecord(flag: IntegrityFlag): boolean {
  if (flag.signal === "detector_heartbeat") return true;
  if (flag.signal !== "unmonitored") return false;
  if (/heartbeat/i.test(flag.rationale)) return true;
  return (
    numberMetric(flag, "interval_s") != null ||
    numberMetric(flag, "gap_s") != null ||
    numberMetric(flag, "since_last_s") != null
  );
}

function pauseSeconds(flag: IntegrityFlag): number | null {
  return numberMetric(flag, "gap_s") ?? numberMetric(flag, "since_last_s");
}

function heartbeatInterval(flags: IntegrityFlag[]): number {
  for (const flag of flags) {
    const interval = numberMetric(flag, "interval_s");
    if (interval != null && interval > 0) return interval;
  }
  return DEFAULT_HEARTBEAT_S;
}

function numberMetric(flag: IntegrityFlag, key: string): number | null {
  const raw = flag.evidence?.metrics?.[key];
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  return null;
}

function asSeverity(value: string): IntegritySeverity {
  if (value === "high" || value === "medium" || value === "low" || value === "info") {
    return value;
  }
  return "info";
}
