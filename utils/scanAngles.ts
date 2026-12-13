import { parseLabel, expiryReadings } from './labelScan';
import type { LabelFields } from './labelScan';

export interface ScanLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}
export interface ScanPass { mode: string; lines: ScanLine[] }
export interface Angle { uri: string; passes: ScanPass[] }
export type Field = keyof LabelFields;
export const keys: Field[] = ['name', 'strength', 'quantity', 'expiry', 'manufacturer'];
type Option = { value: string; sources: number[]; reliable: boolean };
const center = (l: ScanLine) => l.x + l.width / 2;
const score = (l: ScanLine) => l.height * Math.sqrt(l.width) * (1 - Math.abs(center(l) - 0.5));
const confident = (l: ScanLine) => l.confidence >= 0.75;
const marker = /\b(?:exp(?:iry|ires|iration|iy)?\.?|best\s*before|use\s*(?:by|before)|bb)\b/i;
const pack = /\d\s*(?:caps|tab|vial|pill|sachet)/i;
const units = /\d\s*(?:mcg|µg|mg|g|iu|units?)/i;
const headingNoise = /^(?:exp|batch|mfg|mfd|manufactur|marketed|warning|keep|store|directions|price|mrp|lot|use by|best before|net |pack |qty)/i;

const otherLabel = /\b(?:mfg|mfd|mfr|manufactur(?:ed|ing|e)|batch|lot|packed|pkd|mrp)\b/i;
const midY = (line: ScanLine) => line.y + line.height / 2;

// Compare label/value pairs within one OCR pass. OCR block order often lists
// the entire label column before the value column.
function distance(label: ScanLine, value: ScanLine) {
  const h = Math.max(label.height, value.height, 0.01);
  const row = Math.abs(midY(label) - midY(value)) / h;
  const gap = value.x - label.x - label.width;
  if (row <= 0.95 && gap >= -0.04 && gap < 0.55 && value.x > label.x) {
    return row + Math.max(0, gap) * 0.6;
  }
  const below = (value.y - label.y) / h;
  const alignment = Math.min(Math.abs(value.x - label.x), Math.abs(center(value) - center(label)));
  if (below >= 0.6 && below <= 2.6 && alignment < 0.13) return 1.4 + below * 0.4 + alignment;
  return Infinity;
}

function nearbyExpiry(label: ScanLine, lines: ScanLine[]) {
  const direct = expiryReadings(label.text);
  if (direct.length) return { readings: direct, support: [label] };
  if (!/(?:exp(?:iry|ires|iration|iy)?|best\s*before|use\s*(?:by|before)|bb)[.,]?\s*(?:date)?\s*[:.-]?$/i.test(label.text)) return;
  const owners = lines.filter(l => marker.test(l.text) || otherLabel.test(l.text));
  const ranked = lines.flatMap(value => {
    if (owners.includes(value)) return [];
    const cost = distance(label, value);
    if (!Number.isFinite(cost)) return [];
    // A closer manufacturing or batch label wins, even if its value resembles a date.
    if (owners.some(owner => owner !== label && distance(owner, value) <= cost + 0.06)) return [];
    const readings = expiryReadings('EXP ' + value.text);
    return readings.length ? [{ cost, readings, value }] : [];
  }).sort((a, b) => a.cost - b.cost);
  if (!ranked.length) return;
  const best = ranked.filter(r => r.cost - ranked[0].cost < 0.12);
  return { readings: best.flatMap(r => r.readings), support: [label, ...best.map(r => r.value)] };
}

function candidates(pass: ScanPass, emit: (key: Field, value: string, support: ScanLine[], raw?: string) => void) {
  const lines = pass.lines.filter(l => l.width > 0 && l.height > 0 && l.text.trim())
    .slice().sort((a, b) => a.y - b.y || a.x - b.x);
  if (!lines.length) return;
  const title = lines.filter(l => /[a-z]{3}/i.test(l.text) && !headingNoise.test(l.text)
    && !pack.test(l.text) && !/^\d/.test(l.text)).sort((a, b) => score(b) - score(a))[0];
  // Keep adjacent lines from the prominent label column, ignoring smaller side print.
  const column = title ? lines.filter(l =>
    Math.abs(center(l) - center(title)) < Math.max(0.16, title.width * 0.57) &&
    l.height >= title.height * 0.48 && !headingNoise.test(l.text) && !pack.test(l.text)) : [];
  const front = parseLabel(column.map(l => l.text).join('\n'));
  const full = parseLabel(lines.map(l => l.text).join('\n'));
  const name = front.name || full.name || (title ? parseLabel(title.text).name : '');
  if (title && name && !/^(?:powder|tablets?|inhalation|capsules?|solution|syrup)\b/i.test(name)) {
    const supporting = column.filter(l => name.toLowerCase().includes(l.text.toLowerCase()));
    emit('name', name, supporting.length ? supporting : [title]);
  }
  const strengthLines = lines.filter(l => units.test(l.text));
  if (front.strength.includes('+')) {
    emit('strength', front.strength, strengthLines);
  } else if (full.strength) {
    emit('strength', full.strength, strengthLines);
  } else {
    // Competing standalone strengths must be compared, never concatenated across photos.
    for (const l of strengthLines) emit('strength', parseLabel(l.text).strength, []);
  }
  for (const l of lines) {
    if (pack.test(l.text)) emit('quantity', parseLabel(l.text).quantity, [l]);
    const maker = parseLabel(l.text).manufacturer;
    if (maker) emit('manufacturer', maker, [l]);
    const logo = l.text.match(/^\s*&\s+([a-z][a-z .'-]{2,38})$/i);
    if (logo) emit('manufacturer', logo[1], []);
    if (!marker.test(l.text)) continue;
    const found = nearbyExpiry(l, lines);
    if (!found) continue;
    for (const { raw, dates } of found.readings) {
      for (const date of dates) emit('expiry', date, found.support, raw);
    }
  }
}

export function mergeAngles(angles: Angle[]) {
  const printed = new Set<string>();
  const options: Record<Field, Option[]> = { name: [], strength: [], quantity: [], expiry: [], manufacturer: [] };
  const fields: LabelFields = { name: '', strength: '', quantity: '', expiry: '', manufacturer: '' };
  angles.forEach((angle, index) => angle.passes.forEach(pass => candidates(pass, (key, value, lines, raw) => {
    if (key === 'expiry' && raw) printed.add(raw);
    if (!value) return;
    const list = options[key];
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    let option = list.find(o => norm(o.value) === norm(value));
    if (!option) {
      option = { value, reliable: false, sources: [] };
      list.push(option);
    }
    if (!option.sources.includes(index)) option.sources.push(index);
    if (lines.length && lines.every(confident)) option.reliable = true;
  })));
  for (const key of keys) {
    const list = options[key];
    if (list.length === 1 && list[0].reliable) fields[key] = list[0].value;
  }
  // Keep the printed order on screen until the user resolves ambiguous dates.
  const reviewExpiry = options.expiry.length === 1 ? options.expiry[0].value :
    printed.size === 1 ? [...printed][0] : '';
  if (options.expiry.length > 1) options.expiry.forEach(option => { option.reliable = false; });
  return { fields, options, reviewExpiry };
}
