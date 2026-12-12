// Navigation only. Never send credentials, local data or referrer to this URL.
export function sharedLink(input: string): string | null {
  const value = input.trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/.test(value)
    ? value : null;
}
