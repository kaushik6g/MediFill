const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('fs');
const js = ts.transpileModule(fs.readFileSync(require.resolve('../utils/scanAngles.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const api = {};
new Function('exports', 'require', js)(api, () => require('../utils/labelScan.ts'));
const { mergeAngles } = api;
const line = (text, y, overrides = {}) => ({ text, y, x: .2, width: .55, height: .06, confidence: .96, ...overrides });
const photo = (...lines) => ({ uri: 'file:///example.jpg', passes: [{ mode: 'Original', lines }] });
const front = photo(line('Example Tablets 20 mg', .2), line('10 tablets', .5));
const side = photo(line('EXP', .1), line('12/2028', .17), line('Manufactured by Example Labs', .6));

test('a second angle fills missing fields, removal restores original suggestions', () => {
  const result = mergeAngles([front, side]);
  assert.deepEqual(result.fields, { name: 'Example', strength: '20mg', quantity: '10', expiry: '2028-12', manufacturer: 'Example Labs' });
  assert.equal(mergeAngles([front]).fields.expiry, '');
  assert.deepEqual(result.options.expiry[0].sources, [1]);
});

test('different readings are choices, never stitched into a new strength', () => {
  const result = mergeAngles([front, photo(line('Example Tablets 30 mg', .2))]);
  assert.equal(result.fields.strength, '');
  assert.equal(result.options.strength.length, 2);
  assert.deepEqual(result.options.name[0].sources, [0, 1]);
});

test('low and unknown confidence require confirmation and enhanced passes are deduplicated', () => {
  const p = photo(line('EXP 12/2028', .5, {confidence: .45}));
  p.passes.push({mode: 'Contrast', lines: [line('EXP 12/2028', .5, {confidence: -1})]});
  assert.equal(mergeAngles([p]).fields.expiry, '');
  assert.equal(mergeAngles([p]).options.expiry.length, 1);
  p.passes.push({mode:'Threshold', lines:[line('EXP 12/2029', .5)]});
  assert.equal(mergeAngles([p]).fields.expiry, '');
  assert.equal(mergeAngles([p]).options.expiry.length, 2);
});

test('box layout filters side print out of a multiline combination', () => {
  const p = photo(line('ALPHA AND', .1), line('BETA', .2), line('SALT', .3), line('POWDER FOR', .4),
    line('INHALATION', .5), line('50 MCG250 MCG', .6), line('30 Capsules', .8),
    line('Other words', .23, {x:.84, height:.02, width:.12}));
  const result = mergeAngles([p]);
  assert.equal(result.fields.name, 'ALPHA AND BETA SALT');
  assert.equal(result.fields.strength, '50 mcg + 250 mcg');
  assert.equal(result.fields.quantity, '30');
});

test('a distant date, a date on another photo and ambiguous dates do not autofill', () => {
  assert.equal(mergeAngles([photo(line('EXP', .1), line('2028-10-20', .7))]).fields.expiry, '');
  assert.equal(mergeAngles([photo(line('EXP', .1)), photo(line('2028-10-20', .2))]).fields.expiry, '');
  const choices = mergeAngles([photo(line('EXP 01/02/2028', .2))]);
  assert.equal(choices.fields.expiry, '');
  assert.equal(choices.options.expiry.length, 2);
});
