import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { APIError } from "../../api/api";

type Fetcher<T, Args extends unknown[]> = (...args: Args) => Promise<T>;

// Status -> error page. Statuses without an entry stay on the page.
type RedirectMap = Partial<Record<number, string>>;

const defaultRedirectMap: RedirectMap = {
  401: "/401",
  404: "/404",
  500: "/500",
  0: "/500", // uknown error
};
/**
 * A reusable UI hook for handling API data fetching with loading and error state management.
 *
 * This hook simplifies common fetcher patterns by managing internal state:
 * - `data`: the fetched result
 * - `loading`: whether the request is in progress
 * - `error`: the error message (if any)
 * - `errorStatus`: HTTP status code if the error is an `APIError`, otherwise 0
 * - `call`: function to manually trigger the fetch with arguments
 *
 * ### `call`
 * Unlike hooks that fetch automatically on mount, this design exposes a `call` function
 * so users can explicitly decide when and how to fetch data. This is especially useful for:
 * - Fetching data based on dynamic parameters (e.g., inside `useEffect`)
 * - Re-fetching on user action (e.g., button click)
 * - Delaying fetch until certain conditions are met
 *
 * ### Example usage
 * ```ts
 * const { data, loading, error, errorStatus, call } = fetcherApiCallback(fetchLeaderBoard);
 *
 * useEffect(() => {
 *   call(id);
 * }, [id]);
 * ```
 *
 * @template T - The return type of the fetcher function
 * @template Args - The parameter types of the fetcher function
 * @param fetcher - A function that returns a promise of type `T`
 * @param redirectMap - A map of HTTP status codes to redirect routes (default fallback):
 * ```ts
 * const defaultRedirectMap: RedirectMap = {
 *   401: '/401',
 *   404: '/404',
 *   500: '/500',
 *   0: '/500', // 0 indicates unknown error
 * };
 * ```
 * @returns An object with `data`, `loading`, `error`, `errorStatus`, and `call`
 */
function useFetcher<T, Args extends unknown[]>(
  fetcher: Fetcher<T, Args>,
  redirectMap: RedirectMap = defaultRedirectMap,
  {
    loadingGracePeriodMs = 0,
  }: { loadingGracePeriodMs?: number } = {},
) {
  const navigate = useNavigate();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const call = useCallback(
    async (...params: Args) => {
      // reset error and status for incoming data
      setError(null);
      setErrorStatus(null);

      // If grace period is set, delay showing the spinner.
      // If data arrives before the timer fires, the spinner never appears.
      if (loadingGracePeriodMs > 0) {
        if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
        graceTimerRef.current = setTimeout(() => {
          setLoading(true);
        }, loadingGracePeriodMs);
      } else {
        setLoading(true);
      }

      try {
        const result = await fetcher(...params);
        setData(result);
        return result;
      } catch (e: unknown) {
        const status = e instanceof APIError ? e.status : 0;
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
        setErrorStatus(status);
        console.error(
          `error status: ${status > 0 ? status : "unknown"}, details: ${msg}`,
        );

        // Redirect to the configured error page, if any. navigate() only
        // returns a promise under data routers; nothing to await here.
        const redirectPath = redirectMap[status];
        if (redirectPath !== undefined) {
          void navigate(redirectPath);
        }
        return undefined;
      } finally {
        // Cancel grace timer if data arrived before it fired
        if (graceTimerRef.current) {
          clearTimeout(graceTimerRef.current);
          graceTimerRef.current = null;
        }
        // notice navigate() is non-blocking, React will still complete the current
        // render/update cycle unless the route changes synchronously.
        setLoading(false);
        setHasLoaded(true);
      }
    },
    [fetcher, navigate, redirectMap, loadingGracePeriodMs],
  );

  return { data, error, errorStatus, loading, hasLoaded, call };
}

// The exported name predates the hook naming convention; callers treat it as a hook.
export const fetcherApiCallback = useFetcher;
