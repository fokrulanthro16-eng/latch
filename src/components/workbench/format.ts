export function formatUsdCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    return `${String(cents)}c`;
  }
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  const formattedDollars = dollars.toLocaleString('en-US');
  const formattedCents = String(remainder).padStart(2, '0');
  return `${negative ? '-' : ''}$${formattedDollars}.${formattedCents}`;
}

export function formatSignedDeltaCents(deltaCents: number): string {
  if (!Number.isSafeInteger(deltaCents)) {
    return String(deltaCents);
  }
  if (deltaCents === 0) return '$0.00';
  return deltaCents > 0 ? `+${formatUsdCents(deltaCents)}` : formatUsdCents(deltaCents);
}

export function parseUsdToCents(raw: string): { valid: true; cents: number } | { valid: false; error: string } {
  const trimmed = raw.trim().replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { valid: false, error: 'Enter a non-negative USD amount with at most 2 decimals' };
  }
  const parts = trimmed.split('.');
  const whole = Number(parts[0] ?? '0');
  const frac = (parts[1] ?? '').padEnd(2, '0');
  const cents = whole * 100 + Number(frac);
  if (!Number.isSafeInteger(cents) || cents < 0) {
    return { valid: false, error: 'Amount exceeds safe integer cent range' };
  }
  return { valid: true, cents };
}

export function centsToUsdInput(cents: number): string {
  const whole = Math.floor(cents / 100);
  const frac = String(cents % 100).padStart(2, '0');
  return `${whole}.${frac}`;
}

export function truncateHash(hash: string, prefixLen = 12, suffixLen = 0): string {
  if (hash.length <= prefixLen + suffixLen) return hash;
  if (suffixLen <= 0) return hash.slice(0, prefixLen);
  return `${hash.slice(0, prefixLen)}...${hash.slice(-suffixLen)}`;
}

export function formatUtcTimestamp(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return String(ms);
  return `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  if (element.isContentEditable === true) return true;
  const tag = element.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function buildSingleLineCurl(origin: string, payloadText: string): string {
  let compact = payloadText.trim();
  try {
    compact = JSON.stringify(JSON.parse(compact));
  } catch {
    compact = compact.replace(/\s+/g, ' ');
  }
  const escaped = compact.replace(/'/g, `'"'"'`);
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `curl -s -X POST ${cleanOrigin}/api/v1/mcp -H "content-type: application/json" -d '${escaped}'`;
}
