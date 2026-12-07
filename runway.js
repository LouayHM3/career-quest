export const runwayOpeningMs = 3000;
export const runwayPassMs = 10000;
export const runwayClosingMs = 4000;

export function runwayDuration(count) {
  return runwayOpeningMs + count * runwayPassMs + runwayClosingMs;
}
