export interface LabelFields {
  name: string;
  strength: string;
  quantity: string;
  expiry: string;
  manufacturer: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

export function validDate(year: number, month: number, day: number) {
  if (![year, month, day].every(Number.isInteger) || year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 ||
      day > new Date(year, month, 0).getDate()) return '';
  return [year, pad(month), pad(day)].join('-');
}

// Return every valid interpretation instead of guessing the order of day/month.
export function expiryChoices(value: string): string[] {
  const input = value.trim().toLowerCase()
    .replace(/(\d)(st|nd|rd|th)\b/g, '$1')
    .replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[–—]/g, '-');
  const choices = new Set<string>();
  const add = (y: string, m: string, d?: string) => {
    if (!/^(?:\d{2}|\d{4})$/.test(y) || (d !== undefined && !/^\d{1,2}$/.test(d))) return;
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const month = /^\d{1,2}$/.test(m) ? Number(m) : months.indexOf(m.slice(0, 3)) + 1;
    const iso = validDate(year, month, d === undefined ? 1 : Number(d));
    if (iso) choices.add(d === undefined ? iso.slice(0, 7) : iso);
  };
  if (/^\d{8}$/.test(input)) {
    add(input.slice(0, 4), input.slice(4, 6), input.slice(6));
    add(input.slice(4), input.slice(2, 4), input.slice(0, 2));
    add(input.slice(4), input.slice(0, 2), input.slice(2, 4));
  } else if (/^\d{6}$/.test(input)) {
    add(input.slice(0, 4), input.slice(4));
    add(input.slice(2), input.slice(0, 2));
    add(input.slice(4), input.slice(2, 4), input.slice(0, 2));
    add(input.slice(4), input.slice(0, 2), input.slice(2, 4));
  } else if (/^\d{4}$/.test(input) && !/^(19|20)\d\d$/.test(input)) {
    add(input.slice(2), input.slice(0, 2));
  } else {
    const parts = input.split(/[.,/\s-]+/);
    const [a, b, c] = parts;
    if (parts.length === 2) {
      if (/^\d{4}$/.test(a)) add(a, b);
      else add(b, a);
    } else if (parts.length === 3) {
      if (/^\d{4}$/.test(a)) add(a, b, c);
      else { add(c, b, a); add(c, a, b); }
    }
  }
  return [...choices];
}

export function scannedExpiries(text: string): string[] {
  return [...new Set(expiryReadings(text).flatMap(r => r.dates))];
}

export function expiryReadings(text: string) {
  const results: { raw: string; dates: string[] }[] = [];
  text = text.replace(/(\d)\s*([./-])\s*(?=\d)/g, '$1$2')
    .replace(/\b(exp(?:iry)?)[.,]\s*date/gi, 'EXP DATE');
  const marker = /\b(?:exp(?:iry|ires|iration|iy)?\.?(?:\s*date)?|best\s*before|use\s*(?:by|before)|bb)\s*[:.-]?\s*/gi;
  for (const match of text.matchAll(marker)) {
    const after = text.slice(match.index! + match[0].length).split('\n')[0]
      .replace(/\s+\d+\s*(?:capsules?|tablets?|tabs?|caps?|mg|ml|vials?)\b.*$/i, '')
      .replace(/[–—]/g, '-');
    const raw = after.match(/^(?:\d{1,4}(?:st|nd|rd|th)?|[a-z]{3,9})(?:[.,/ \t–—-]*(?:\d{1,4}(?:st|nd|rd|th)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)){1,2}(?!\d)/i)?.[0];
    if (raw) {
      const dates = expiryChoices(raw);
      if (dates.length) results.push({ raw, dates });
    }
  }
  return results;
}

function unique(values: string[]) {
  const found = [...new Set(values.filter(Boolean))];
  return found.length === 1 ? found[0] : '';
}

// Only join a multiline heading when it has a connector and a dosage form.
// Ignore isolated logo characters, but never correct spelling or invent a brand.
function combinationHeading(lines: string[]) {
  const header: string[] = [];
  for (const line of lines.slice(0, 10)) {
    if (/^[a-z0-9]$/i.test(line) || /^rx$/i.test(line)) continue;
    const form = line.search(/\b(?:powder|tablets?|inhalation|capsules?|syrup|suspension|solution|cream|ointment|injection)\b|\d+(?:\.\d+)?\s*(?:mcg|mg|µg|iu|g)/i);
    const part = (form < 0 ? line : line.slice(0, form)).replace(/^rx\s+/i, '').trim();
    if (part) header.push(part);
    if (form >= 0) {
      const name = header.join(' ');
      const components = name.split(/\s+(?:and|[+&])\s+/i);
      if (name.length <= 60 && components.length >= 2 &&
        components.every(c => /^[a-z][a-z'-]{2,}(?: [a-z][a-z'-]{1,}){0,2}$/i.test(c)) &&
        !/\b(?:keep|store|take|use|warning|batch|expiry|manufactured|directions|children)\b/i.test(name)) {
        return name;
      }
      break;
    }
  }
  return '';
}

export function parseLabel(text: string): LabelFields {
  const lines = text.replace(/[®™©]/g, '').split(/\r?\n/).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const label = lines.join('\n');
  const strengths = /\b(\d+(?:\.\d+)?)\s*(mcg|µg|mg|g|iu|units?)(?:\s*\/\s*(?:\d+(?:\.\d+)?\s*)?ml)?\b/gi;
  const heading = combinationHeading(lines);
  // ML Kit can collapse the separator between "50 MCG" and "250 MCG".
  const normalized = lines.join(' ').replace(/(\d\s*(?:mcg|µg|mg|iu|units?|g))(?=\d)/gi, '$1 ');
  const matches = [...normalized.matchAll(strengths)];
  const values = matches.map(m => m[0].replace(/\s+/g, '').toLowerCase());
  const paired = heading && matches.length === heading.split(/\s+(?:and|[+&])\s+/i).length &&
    matches.slice(1).every((m, i) => {
      const previous = matches[i];
      const gap = normalized.slice(previous.index! + previous[0].length, m.index);
      return /^\s*(?:[+&]|and)?\s*$/i.test(gap);
    });
  const strength = paired ? values.map(value => value.replace(/^(\d+(?:\.\d+)?)/, '$1 ')).join(' + ') : matches.length > 1 && heading ? '' : unique(values);
  const quantity = unique([...label.matchAll(/\b(?:(\d{1,3})\s*[x×]\s*)?(\d{1,4})\s*(?:tablets?|tabs?|capsules?|caps?|sachets?|vials?|pills?)\b/gi)]
    .map(m => String(Number(m[1] ?? 1) * +m[2])));
  const names: string[] = [];
  for (const line of lines) {
    if (/^(?:manufactur|marketed|licensed|distributed|direction|ingredients|storage|address|medicine only|dosage form|prescription|mfg|mfd|batch|lot|b\.?\s*no|exp|mrp|price|store|keep|warning|composition|each|dosage|for |take |contains|schedule|pack|net |qty|use |best |\d)/i.test(line)) continue;
    const i = line.search(strengths);
    const candidate = (i < 0 ? line : line.slice(0, i)).replace(/^rx\s+/i, '')
      .replace(/\b(?:tablets?|capsules?|syrup|ip|bp|usp)\b.*$/i, '').trim();
    if (/^[a-z][a-z0-9 .'-]{2,48}$/i.test(candidate) && candidate.split(' ').length <= 4) names.push(candidate);
  }
  return {
    name: heading || unique(names), strength, quantity,
    expiry: unique(scannedExpiries(label)),
    manufacturer: unique(lines.map(s => s.match(/^(?:manufactured|mfg\.?|mfd\.?)\s+by\s*:?\s*(.{3,70})$/i)?.[1] ?? '')),
  };
}
