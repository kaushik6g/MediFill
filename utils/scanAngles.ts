import { parseLabel, scannedExpiries } from './labelScan';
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

function candidates(pass: ScanPass, emit: (key: Field, value: string, support: ScanLine[]) => void) {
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
    let support = [l];
    let dates = scannedExpiries(l.text);
    if (!dates.length && /(?:exp(?:iry|ires|iration|iy)?|best\s*before|use\s*(?:by|before)|bb)\.?\s*(?:date)?\s*[:.-]?$/i.test(l.text)) {
      // Link a detached date only to the nearest value on the right or directly below.
      const nearby = lines.filter(n => n !== l && /^(?:\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(n.text) &&
        ((Math.abs(n.y - l.y) < l.height * 0.65 && n.x >= l.x + l.width * 0.8 && n.x - l.x - l.width < 0.18) ||
         (n.y > l.y && n.y - l.y < l.height * 2.3 && Math.abs(n.x - l.x) < 0.11)));
      if (nearby.length === 1) {
        support = [l, nearby[0]];
        dates = scannedExpiries('EXP ' + nearby[0].text);
      }
    }
    for (const date of dates) emit('expiry', date, dates.length > 1 ? [] : support);
  }
}

export function mergeAngles(angles: Angle[]) {
  const options: Record<Field, Option[]> = { name: [], strength: [], quantity: [], expiry: [], manufacturer: [] };
  const fields: LabelFields = { name: '', strength: '', quantity: '', expiry: '', manufacturer: '' };
  angles.forEach((angle, index) => angle.passes.forEach(pass => candidates(pass, (key, value, lines) => {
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
  return { fields, options };
}
