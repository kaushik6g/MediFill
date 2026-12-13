export interface LabelFields {
  name: string;
  strength: string;
  quantity: string;
  expiry: string;
  batch: string;
  manufacturer: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

export function validDate(year: number, month: number, day: number) {
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 ||
      day > new Date(year, month, 0).getDate()) return '';
  return [year, pad(month), pad(day)].join('-');
}

function readExpiry(value: string) {
  const parts = value.toLowerCase().split(/[./\s-]+/);
  const last = parts[parts.length - 1];
  const yearFirst = parts[0].length === 4 && /^\d+$/.test(parts[0]);
  const year = yearFirst ? +parts[0] : last.length === 2 ? 2000 + +last : +last;
  const m = parts[yearFirst || parts.length === 3 ? 1 : 0];
  const month = +m || months.indexOf(m.slice(0, 3)) + 1;
  if (parts.length === 2) return validDate(year, month, 1).slice(0, 7);
  const day = +(yearFirst ? last : parts[0]);
  // Ambiguous numeric day/month order needs a manual check.
  if (!yearFirst && +m && day <= 12 && day !== month) return '';
  return validDate(year, month, day);
}

function unique(values: string[]) {
  const found = [...new Set(values.filter(Boolean))];
  return found.length === 1 ? found[0] : '';
}

export function parseLabel(text: string): LabelFields {
  const lines = text.replace(/[®™©]/g, '').split(/\r?\n/).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const label = lines.join('\n');
  const exp = /\b(?:exp(?:iry|ires|iration)?\.?(?:\s*date)?|best\s+before|use\s+before)\s*[:.-]?\s*(\d{4}[./-]\d{1,2}(?:[./-]\d{1,2})?|(?:\d{1,2}[./-])?(?:\d{1,2}|[a-z]{3,9})[ ./-]+(?:\d{4}|\d{2}))\b/gi;
  const strengths = /\b(\d+(?:\.\d+)?)\s*(mcg|µg|mg|g|iu|units?)(?:\s*\/\s*(?:\d+(?:\.\d+)?\s*)?ml)?\b/gi;
  const strength = unique([...lines.join(" ").matchAll(strengths)].map(m => m[0].replace(/\s+/g, '').toLowerCase()));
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
    name: unique(names), strength, quantity,
    expiry: unique([...label.matchAll(exp)].map(m => readExpiry(m[1]))),
    batch: unique([...label.matchAll(/\b(?:batch|lot|b\.)(?:\s*no\.?)?\s*[:#-]?\s*([a-z0-9-]{3,24})\b/gi)].map(m => m[1])),
    manufacturer: unique(lines.map(s => s.match(/^(?:manufactured|mfg\.?|mfd\.?)\s+by\s*:?\s*(.{3,70})$/i)?.[1] ?? '')),
  };
}
