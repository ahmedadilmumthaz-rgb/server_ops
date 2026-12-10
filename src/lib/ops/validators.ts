export function assertSafeName(
  value: string,
  label: string,
  pattern = /^[a-zA-Z0-9._@-]+$/
): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("..") || !pattern.test(trimmed)) {
    throw new Error(`Invalid ${label}: "${value}"`);
  }
  return trimmed;
}

export function assertSafeDbIdentifier(value: string, label = "identifier"): string {
  const trimmed = value.trim();
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(trimmed)) {
    throw new Error(`Invalid PostgreSQL ${label}: "${value}"`);
  }
  return trimmed;
}

export function assertSafeUfwPort(value: string): string {
  const trimmed = value.trim();
  const portOrRange = /^\d{1,5}(:\d{1,5})?(\/(tcp|udp))?$/;
  const appProfile = /^[a-zA-Z0-9 _.-]{1,40}$/;
  if (!trimmed || (!portOrRange.test(trimmed) && !appProfile.test(trimmed))) {
    throw new Error(`Invalid UFW port/profile: "${value}"`);
  }
  return trimmed;
}

export function assertSafeIpOrAny(value: string): string {
  const trimmed = value.trim();
  if (trimmed.toLowerCase() === "any") return "any";
  const ipOrCidr = /^[0-9a-fA-F.:]+(\/\d{1,3})?$/;
  if (!ipOrCidr.test(trimmed)) {
    throw new Error(`Invalid IP/CIDR address: "${value}"`);
  }
  return trimmed;
}
