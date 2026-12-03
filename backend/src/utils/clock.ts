/**
 * The single source of "now" / "today" for the Module 6 alert and delivery-date rules, so tests can
 * substitute a clock (vi.mock of this module) instead of waiting for real days to pass.
 * "Today" is the UTC calendar date, as everywhere else in the API.
 */
export function currentTime(): Date {
  return new Date();
}

/** Today's calendar date (UTC) as YYYY-MM-DD. ISO dates compare correctly as strings. */
export function currentDateUtc(): string {
  return currentTime().toISOString().slice(0, 10);
}
