export const CONTROL_CHAR_REGEX = /[\r\n\0]/;
const EMAIL_DOMAIN_REGEX = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/;
const ANGLE_ADDR_REGEX = /^([^<>]*)<([^<>]+)>([^<>]*)$/;

export function extractEmailDomain(address: string): string | null {
  if (CONTROL_CHAR_REGEX.test(address)) return null;
  const trimmed = address.trim();
  if (trimmed.length === 0) return null;

  const openCount = (trimmed.match(/</g) ?? []).length;
  const closeCount = (trimmed.match(/>/g) ?? []).length;
  if (openCount !== closeCount || openCount > 1) return null;

  let candidate = trimmed;
  if (openCount === 1) {
    const match = ANGLE_ADDR_REGEX.exec(trimmed);
    if (!match) return null;
    const prefix = match[1];
    const inner = match[2];
    const suffix = match[3];
    if (prefix.includes('@') || suffix.includes('@') || suffix.trim().length > 0) {
      return null;
    }
    candidate = inner.trim();
  }

  if (
    candidate.length === 0 ||
    /[()\s<>]/.test(candidate) ||
    CONTROL_CHAR_REGEX.test(candidate)
  ) {
    return null;
  }

  const parts = candidate.split('@');
  if (parts.length !== 2) return null;
  const [localPart, rawDomain] = parts;
  if (localPart.length === 0 || rawDomain.length === 0) return null;

  const domain = rawDomain.toLowerCase();
  return EMAIL_DOMAIN_REGEX.test(domain) ? domain : null;
}
