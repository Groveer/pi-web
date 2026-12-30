import { orderedTerminalInput, type TerminalInputState } from "./terminal-input-order";

/** Bounded replay; a new stream replays the last MAX_BACKLOG of it. */
export const MAX_TERMINAL_BACKLOG = 128 * 1024;
export const TERMINAL_RECONNECT_MS = 120_000;

export function terminalDimension(value: number, fallback: number): number {
  return Math.min(1000, Math.max(2, Number.isFinite(value) ? Math.floor(value) : fallback));
}

/** `text.slice(start)` without starting on the trailing half of a surrogate pair. */
function sliceFrom(text: string, start: number): string {
  let from = Math.max(0, start);
  if (from < text.length) {
    const code = text.charCodeAt(from);
    if (code >= 0xdc00 && code <= 0xdfff) from += 1;
  }
  return text.slice(from);
}

export function appendTerminalOutput(record: { backlog: string; offset: number }, text: string): void {
  record.backlog += text;
  // Cut back once it has doubled, not on every chunk: each cut copies the whole replay.
  if (record.backlog.length > 2 * MAX_TERMINAL_BACKLOG) record.backlog = sliceFrom(record.backlog, record.backlog.length - MAX_TERMINAL_BACKLOG);
  record.offset += text.length;
}

export function replayTerminalOutput(
  backlog: string,
  offset: number,
  after?: number,
): { data: string; offset: number; reset: boolean } {
  const recent = sliceFrom(backlog, backlog.length - MAX_TERMINAL_BACKLOG);
  const start = offset - recent.length;
  const reset = after === undefined || after < start || after > offset;
  return { data: reset ? recent : sliceFrom(recent, after - start), offset, reset };
}

export async function writeTerminalInOrder(
  record: { exited: boolean; inputWriters?: Map<string, TerminalInputState> },
  write: (input: string) => void,
  writerId: string,
  seq: number,
  data: string,
  isAlive: () => boolean,
): Promise<boolean | null> {
  if (record.exited) return null;
  record.inputWriters ??= new Map();
  if (await orderedTerminalInput(record.inputWriters, writerId, seq, data, write)) return true;
  // The shell may have ended, or the terminal been closed, while this was held.
  return record.exited || !isAlive() ? null : false;
}
