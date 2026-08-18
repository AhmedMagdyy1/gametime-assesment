export type EventType =
  | "session_created"
  | "session_resumed"
  | "price_change_shown"
  | "checkout_completed"
  | "session_expired"
  | "checkout_failed";

export interface ContinuityEvent {
  type: EventType;
  sessionId: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

const events: ContinuityEvent[] = [];

export function emitEvent(
  type: EventType,
  sessionId: string,
  payload: Record<string, unknown> = {},
): void {
  const event: ContinuityEvent = {
    type,
    sessionId,
    payload,
    timestamp: new Date().toISOString(),
  };
  events.push(event);
  console.log(`[event] ${type}`, { sessionId, ...payload });
}

export function getEvents(): ContinuityEvent[] {
  return [...events];
}

export function clearEvents(): void {
  events.length = 0;
}
