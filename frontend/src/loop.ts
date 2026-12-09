// The frame loop. Only event listeners, fetch callbacks and render's own return value schedule
// a frame. render returns the wall-clock time of the next frame it needs (a countdown tick, a
// loading grace period ending, a notice expiring); Infinity means "nothing until input".

type Render = (now: number) => number;

let render: Render | null = null;
let raf: number | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

export function setRender(next: Render | null): void {
  render = next;
  if (raf !== null) cancelAnimationFrame(raf);
  if (timer !== null) clearTimeout(timer);
  raf = null;
  timer = null;
}

function runFrame(now: number): void {
  if (render === null) return;
  const wakeAt = render(now);
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (wakeAt === Infinity) return;
  timer = setTimeout(function wakeForNextNeededFrame() {
    timer = null;
    scheduleRender();
  }, Math.max(0, wakeAt - Date.now()));
}

export function scheduleRender(): void {
  if (raf !== null) return;
  raf = requestAnimationFrame(function renderAndMaybeScheduleAnotherRender(now) {
    raf = null;
    runFrame(now);
  });
}

/** Tests: run the scheduled frame now instead of waiting for rAF. */
export function flushRender(): void {
  if (raf === null) return;
  cancelAnimationFrame(raf);
  raf = null;
  runFrame(performance.now());
}
