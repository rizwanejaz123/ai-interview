/** Shared candidate → API integrity post (severity assigned server-side). */

export type IntegrityObservation = {
  signal: string;
  message?: string;
  metrics?: Record<string, number>;
};

function eventId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `evt_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function postIntegrity(
  sessionId: string,
  candidateToken: string,
  body: IntegrityObservation,
): void {
  if (!sessionId || !candidateToken) return;

  const payload = {
    event_id: eventId(),
    observed_at_ms: Date.now(),
    signal: body.signal,
    ...(body.message ? { message: body.message } : {}),
    ...(body.metrics ? { metrics: body.metrics } : {}),
  };

  void fetch(`/api/vetting/sessions/${encodeURIComponent(sessionId)}/integrity`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${candidateToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    keepalive: true,
  })
    .then((response) => {
      if (!response.ok) console.error("integrity post failed", response.status, body.signal);
    })
    .catch((error: unknown) => {
      console.error("integrity post failed", body.signal, error);
    });
}
