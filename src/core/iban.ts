export interface IbanValidation {
  valid: boolean;
  normalized?: string;
  reason?: string;
}

export function validateIban(raw: string): IbanValidation {
  if (typeof raw !== 'string') return { valid: false, reason: 'IBAN must be a string' };
  const normalized = raw.replace(/ /g, '').toUpperCase();
  if (normalized.length < 15 || normalized.length > 34) {
    return { valid: false, reason: 'IBAN length must be between 15 and 34 characters' };
  }
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(normalized)) {
    return { valid: false, reason: 'IBAN structure is invalid' };
  }
  if (raw !== raw.toUpperCase() && raw.replace(/ /g, '') !== raw.replace(/ /g, '').toUpperCase()) {
    return { valid: false, reason: 'Lowercase IBAN characters are not accepted' };
  }

  const rearranged = normalized.slice(4) + normalized.slice(0, 4);
  let remainder = 0;
  for (const character of rearranged) {
    const code = character.charCodeAt(0);
    const expanded = code >= 65 && code <= 90 ? String(code - 55) : character;
    for (const digit of expanded) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  if (remainder !== 1) return { valid: false, reason: 'IBAN checksum is invalid' };
  return { valid: true, normalized };
}