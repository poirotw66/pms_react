// Validate before URL normalization can hide path traversal.
export function sharedLink(input: string): string | null {
  const value = input.trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec(?:#[A-Za-z0-9_-]{43})?$/.test(
    value,
  )
    ? value
    : null;
}

export function workspaceTarget(input: string, account = false) {
  const link = sharedLink(input);
  if (!link) return null;
  return link.includes('#') === !account ? link : null;
}
