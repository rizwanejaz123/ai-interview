"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { ReviewPanel, ReviewShell, secondaryAction } from "@/components/review-shell";
import {
  reviewIntegrity,
  type CheatingRiskLevel,
  type IntegrityActivityItem,
  type IntegritySeverity,
} from "@/lib/integrity-review";
import {
  formatWhen,
  parseAdminReport,
  readApiError,
  skillLabel,
  type AdminReport,
  type QuestionDetail,
  type ScorecardRow,
  type SkillEval,
} from "@/lib/vetting";

export function AdminReportView() {
  const params = useParams<{ id: string }>();
  const rawId = params.id;
  const sessionId = Array.isArray(rawId) ? rawId[0] : rawId;
  const [report, setReport] = useState<AdminReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
          cache: "no-store",
        });
        if (!response.ok) {
          if (!cancelled) setError(await readApiError(response));
          return;
        }
        const parsed = parseAdminReport(await response.json());
        if (!parsed) {
          if (!cancelled) setError("The server returned an unexpected report.");
          return;
        }
        if (!cancelled) setReport(parsed);
      } catch (err) {
        console.error(err);
        if (!cancelled) setError("Could not load this session.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  if (!sessionId) {
    return (
      <ReviewShell signOut title="Session" subtitle="Missing session id.">
        <BackLink />
      </ReviewShell>
    );
  }

  if (error) {
    return (
      <ReviewShell signOut title="Session" subtitle={sessionId}>
        <p role="alert" className="text-sm text-[#8b1e1e]">
          {error}
        </p>
        <div className="mt-4">
          <BackLink />
        </div>
      </ReviewShell>
    );
  }

  if (!report) {
    return (
      <ReviewShell signOut title="Session" subtitle={sessionId}>
        Loading report…
      </ReviewShell>
    );
  }

  const name = report.profile?.name?.trim() || "Unknown candidate";
  const field = report.profile?.field;
  const rows = mergedRows(report);
  const headline =
    report.skill_eval?.weighted_overall ?? meanScore(rows);
  const subtitle = [sessionId, report.state, report.room_name].filter(Boolean).join(" · ");
  const curatedFallback = report.bank_source === "curated_fallback";

  return (
    <ReviewShell signOut title={field ? `${name} · ${field}` : name} subtitle={subtitle}>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <ReviewPanel title="Scorecard">
          {curatedFallback ? (
            <p
              role="status"
              className="mb-3 rounded border border-[#c9a227] bg-[#fff8e1] px-3 py-2 text-sm text-[#5c4a00]"
            >
              Question bank used curated fallback
              {report.bank_id ? ` (${report.bank_id})` : ""}. Prepared bank was unavailable —
              treat scores with caution.
            </p>
          ) : null}
          <p className="text-[42px] font-semibold leading-none tracking-tight">
            {headline == null ? "—" : headline}
            {headline != null ? (
              <span className="text-lg font-medium text-[#5c574c]"> / 5 weighted</span>
            ) : null}
          </p>
          {report.profile && report.profile.skills.length > 0 ? (
            <p className="mt-3 text-sm text-[#5c574c]">
              {report.profile.skills.map((skill) => skillLabel(skill)).join(", ")}
            </p>
          ) : null}
          <SkillEvalBlock skillEval={report.skill_eval} />
          {rows.length === 0 ? (
            <p className="mt-4 text-sm text-[#5c574c]">No questions or scores yet.</p>
          ) : (
            <table className="mt-4 w-full border-collapse text-left text-sm">
              <thead>
                <tr className="text-[#5c574c]">
                  <th className="border-b border-[#d7d0c0] px-1.5 py-2 font-medium">Q</th>
                  <th className="border-b border-[#d7d0c0] px-1.5 py-2 font-medium">Score</th>
                  <th className="border-b border-[#d7d0c0] px-1.5 py-2 font-medium">Feedback</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td className="border-b border-[#d7d0c0] px-1.5 py-2 align-top">
                      <strong>{row.topic}</strong>
                      <div className="text-[#5c574c]">
                        {[row.id, row.source].filter(Boolean).join(" · ")}
                      </div>
                      {row.prompt ? <div className="mt-1 text-[#1c1a16]">{row.prompt}</div> : null}
                      {row.dimensions ? (
                        <div className="mt-1 text-xs text-[#5c574c]">
                          D {row.dimensions.depth} · R {row.dimensions.reasoning} · C{" "}
                          {row.dimensions.communication} · J {row.dimensions.judgment}
                        </div>
                      ) : null}
                    </td>
                    <td className="border-b border-[#d7d0c0] px-1.5 py-2 align-top">
                      {row.score == null ? "—" : row.score}
                    </td>
                    <td className="border-b border-[#d7d0c0] px-1.5 py-2 align-top">
                      {row.feedback || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {report.notes.length > 0 ? (
            <div className="mt-4 text-sm text-[#1f5c3a]">
              {report.notes.map((note) => (
                <p key={note}>Notes: {note}</p>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-sm text-[#5c574c]">No notes yet.</p>
          )}
        </ReviewPanel>

        <ReviewPanel title="Integrity">
          <IntegritySection flags={report.integrity} />
        </ReviewPanel>

        <ReviewPanel title="Transcript" className="lg:col-span-2">
          {report.transcript.length === 0 ? (
            <p className="text-sm text-[#5c574c]">No transcript yet.</p>
          ) : (
            <div className="grid gap-3">
              {report.transcript.map((turn, index) => (
                <div key={`${turn.occurred_at ?? "turn"}-${index}`}>
                  <div className="text-xs uppercase tracking-wide text-[#5c574c]">
                    {turn.role}
                    {turn.occurred_at ? ` · ${formatWhen(turn.occurred_at)}` : ""}
                  </div>
                  <p className="whitespace-pre-wrap">{turn.text}</p>
                </div>
              ))}
            </div>
          )}
        </ReviewPanel>

        {report.coding_snapshots.length > 0 ? (
          <ReviewPanel title="Coding snapshots" className="lg:col-span-2">
            <div className="grid gap-4">
              {report.coding_snapshots.map((snap) => (
                <div key={snap.question_id}>
                  <div className="text-xs uppercase tracking-wide text-[#5c574c]">
                    {snap.question_id}
                    {snap.language ? ` · ${snap.language}` : ""}
                    {snap.final ? " · final" : ""}
                    {snap.occurred_at ? ` · ${formatWhen(snap.occurred_at)}` : ""}
                  </div>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap border border-[#d7d0c0] bg-[#fffdf8] p-3 font-mono text-xs">
                    {snap.code || "(empty)"}
                  </pre>
                </div>
              ))}
            </div>
          </ReviewPanel>
        ) : null}
      </div>
      <div className="mt-5">
        <BackLink />
      </div>
    </ReviewShell>
  );
}

function BackLink() {
  return (
    <Link href="/admin" className={secondaryAction}>
      All sessions
    </Link>
  );
}

type MergedRow = {
  key: string;
  id: string;
  topic: string;
  prompt?: string;
  source?: string;
  score: number | null;
  feedback: string | null;
  dimensions: ScorecardRow["dimensions"];
};

function SkillEvalBlock({ skillEval }: { skillEval: SkillEval | null }) {
  if (!skillEval || skillEval.dimensions.length === 0) return null;
  const scored = skillEval.dimensions.some((dim) => dim.score != null);
  if (!scored) return null;
  return (
    <ul className="mt-4 grid gap-2">
      {skillEval.dimensions.map((dim) => {
        const pct = dim.score == null ? 0 : (dim.score / 5) * 100;
        return (
          <li key={dim.id}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>
                {dim.label}
                <span className="text-[#5c574c]"> · {Math.round(dim.weight * 100)}%</span>
              </span>
              <span className="font-medium tabular-nums">
                {dim.score == null ? "—" : dim.score}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden bg-[#efe8d8]">
              <div className="h-full bg-[#1c1a16]" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function mergedRows(report: AdminReport): MergedRow[] {
  const scored = new Map<string, ScorecardRow>();
  for (const row of report.scorecard) {
    if (row.question_id) scored.set(row.question_id, row);
  }
  const used = new Set<string>();
  const rows: MergedRow[] = report.questions.map((question) => {
    used.add(question.id);
    return fromQuestion(question, scored.get(question.id));
  });
  report.scorecard.forEach((row, index) => {
    if (row.question_id && used.has(row.question_id)) return;
    rows.push({
      key: row.question_id || `score-${index}`,
      id: row.question_id || "",
      topic: row.topic || "Question",
      score: row.score,
      feedback: row.feedback,
      dimensions: row.dimensions,
    });
  });
  return rows;
}

function fromQuestion(question: QuestionDetail, score: ScorecardRow | undefined): MergedRow {
  return {
    key: question.id,
    id: question.id,
    topic: question.topic,
    prompt: question.prompt,
    source: question.source,
    score: score?.score ?? null,
    feedback: score?.feedback ?? null,
    dimensions: score?.dimensions ?? null,
  };
}

function meanScore(rows: MergedRow[]): number | null {
  const scores = rows.flatMap((row) => (typeof row.score === "number" ? [row.score] : []));
  if (scores.length === 0) return null;
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  return Math.round(mean * 10) / 10;
}

function IntegritySection({ flags }: { flags: AdminReport["integrity"] }) {
  const review = reviewIntegrity(flags);
  const groups = groupActivity(review.activity);
  return (
    <div>
      <div className={`border px-3 py-3 ${riskBoxClass(review.risk.level)}`}>
        <p className="flex items-baseline gap-2">
          <span className="text-[42px] font-semibold leading-none tracking-tight tabular-nums">
            {review.risk.percent}
            <span className="text-lg font-medium">%</span>
          </span>
          <span className="text-sm font-semibold leading-snug">{review.risk.label}</span>
        </p>
        <p className="mt-2 text-sm">{review.risk.summary}</p>
      </div>
      {groups.length === 0 ? (
        <p className="mt-4 text-sm text-[#5c574c]">No concerning activity.</p>
      ) : (
        <div className="mt-4 grid gap-4">
          {groups.map((group) => (
            <section key={group.severity}>
              <h3
                className={`text-xs font-semibold uppercase tracking-[0.04em] ${severityClass(group.severity)}`}
              >
                {severityLabel(group.severity)}
              </h3>
              <ul>
                {group.items.map((item) => (
                  <li key={item.key} className="border-b border-[#d7d0c0] py-2.5">
                    <div className="font-semibold">{item.title}</div>
                    {item.detail ? <p className="mt-1 text-sm">{item.detail}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {review.monitoring ? (
        <p className="mt-4 text-sm text-[#5c574c]">{review.monitoring}</p>
      ) : null}
    </div>
  );
}

function groupActivity(items: IntegrityActivityItem[]): Array<{
  severity: IntegritySeverity;
  items: IntegrityActivityItem[];
}> {
  const groups: Array<{ severity: IntegritySeverity; items: IntegrityActivityItem[] }> = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (!last || last.severity !== item.severity) {
      groups.push({ severity: item.severity, items: [item] });
    } else {
      last.items.push(item);
    }
  }
  return groups;
}

function severityLabel(severity: IntegritySeverity): string {
  if (severity === "high") return "High";
  if (severity === "medium") return "Medium";
  if (severity === "low") return "Low";
  return "Info";
}

function severityClass(severity: IntegritySeverity): string {
  if (severity === "high") return "text-[#8b1e1e]";
  if (severity === "medium") return "text-[#8a5a00]";
  return "text-[#5c574c]";
}

function riskBoxClass(level: CheatingRiskLevel): string {
  if (level === "high") return "border-[#e0b4b4] bg-[#fdf2f2] text-[#8b1e1e]";
  if (level === "elevated") return "border-[#c9a227] bg-[#fff8e1] text-[#5c4a00]";
  if (level === "possible") return "border-[#d7d0c0] bg-[#f7f4ec] text-[#1c1a16]";
  return "border-[#c5d7cb] bg-[#f3f7f4] text-[#1f5c3a]";
}
