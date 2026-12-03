import type { ZodError } from 'zod';

/**
 * Convert Zod issues to the frontend's `details: Record<string, string[]>`
 * (field path -> messages).
 */
export function zodIssuesToDetails(error: ZodError): Record<string, string[]> {
  const details: Record<string, string[]> = {};
  const add = (key: string, message: string) => {
    (details[key] ??= []).push(message);
  };

  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      // Keep the parent path for nested objects (e.g. `lineItems.0.lineTotal`); top-level keys are unchanged.
      for (const key of issue.keys) add([...issue.path, key].join('.'), 'This field is not allowed.');
    } else {
      add(issue.path.join('.') || '_root', issue.message);
    }
  }
  return details;
}
