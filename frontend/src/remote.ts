// Remote resources: a fetch settles into plain data (no rejections past this point), and a
// settled result becomes a Remote slot value for its request key.
import { APIError } from "./api/api";
import type { Remote } from "./state";

export type Settled<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

export function settle<T>(request: Promise<T>): Promise<Settled<T>> {
  return request.then(
    (data): Settled<T> => ({ ok: true, data }),
    (error: unknown): Settled<T> => ({
      ok: false,
      status: error instanceof APIError ? error.status : 0,
      message: error instanceof Error ? error.message : String(error),
    }),
  );
}

export function settledRemote<T>(key: string, result: Settled<T>): Remote<T> {
  return result.ok
    ? { type: "loaded", key, data: result.data }
    : { type: "error", key, status: result.status, message: result.message };
}

/** True when `slot` holds nothing for `key` yet: start that request. */
export function needsLoad<T>(slot: Remote<T>, key: string): boolean {
  return slot.type === "idle" || slot.key !== key;
}
