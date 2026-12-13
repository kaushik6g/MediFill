const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseLabel, validDate } = require('../utils/labelScan.ts');

test('reads printed English names, strengths, counts and batch codes', () => {
  const result = parseLabel('Rx Paracetamol Tablets IP 500 mg\n10 Tablets\nBatch No. AB123\nMFG 01/2024\nEXP 12/2028\nManufactured by Example Labs');
  assert.deepEqual(result, {
    name: 'Paracetamol', strength: '500mg', quantity: '10', batch: 'AB123',
    expiry: '2028-12', manufacturer: 'Example Labs',
  });
});

test('keeps numeric names and recognises repeated strips and named months', () => {
  const info = parseLabel('Dolo 650\n650mg\n10 x 15 tablets\nEXP. DEC 27');
  assert.equal(info.name, 'Dolo 650');
  assert.equal(info.strength, '650mg');
  assert.equal(info.quantity, '150');
  assert.equal(info.expiry, '2027-12');
});

test('does not use manufacturing dates, arbitrary dates or invalid dates as expiry', () => {
  for (const input of ['MFD: 27/09/2026', '31/10/2029', 'EXP 31/02/2028', 'EXP 05/03/2029', 'EXP 15/2029']) {
    assert.equal(parseLabel(input).expiry, '', input);
  }
  assert.equal(parseLabel('EXPIRY DATE: 31/12/2029').expiry, '2029-12-31');
  assert.equal(parseLabel('EXP 2030-01').expiry, '2030-01');
  assert.equal(validDate(2028, 2, 29), '2028-02-29');
  assert.equal(validDate(2029, 2, 29), '');
});

test('leaves conflicting values and multiple strengths for review', () => {
  const result = parseLabel('Alpha 25 mg\nBeta 50 mg\n10 tablets\n20 tablets\nEXP 01/2029\nEXP 03/2030');
  for (const field of ['name', 'strength', 'quantity', 'expiry']) assert.equal(result[field], '');
});

test('preserves concentrations and does not treat liquid volume as a dose count', () => {
  const result = parseLabel('Sample Syrup 125 mg / 5 ml\n100 ml');
  assert.equal(result.strength, '125mg/5ml');
  assert.equal(result.quantity, '');
  assert.equal(parseLabel('2 times daily').strength, '');
});
