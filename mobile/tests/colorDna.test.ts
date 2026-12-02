import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearPairs,
  colorById,
  colorByName,
  difficultCount,
  EMPTY_DNA,
  findPair,
  insights,
  isLossyDna,
  pairKey,
  parseDna,
  partnersFor,
  removePair,
  savePair,
  setIncludeNotes,
  statementFor,
} from '../services/colorDna.ts';

const palette = [
  { id: 'hijau-olive', name_id: 'Hijau olive', hex: '#6B7A2F' },
  { id: 'khaki', name_id: 'Khaki', hex: '#BDB76B' },
  { id: 'biru', name_id: 'Biru', hex: '#1E5AA8' },
  { id: 'ungu', name_id: 'Ungu', hex: '#7B3FA0' },
];
const c = (id: string) => colorById(palette, id)!;

test('palette lookups: by id and by name, unknown gives null', () => {
  assert.equal(colorByName(palette, 'Hijau olive')?.colorId, 'hijau-olive');
  assert.equal(colorById(palette, 'x'), null);
  assert.equal(colorByName(palette, 'hijau olive'), null);
});

test('A/B and B/A are the same pair; saving twice keeps one entry', () => {
  let d = savePair(EMPTY_DNA, { a: c('khaki'), b: c('hijau-olive'), status: 'difficult', source: 'manual' }, 'p1', 10);
  d = savePair(d, { a: c('hijau-olive'), b: c('khaki'), status: 'difficult', source: 'comparison_feedback' }, 'p2', 20);
  assert.equal(d.pairs.length, 1);
  assert.equal(d.pairs[0]!.id, 'p1');
  assert.equal(d.pairs[0]!.createdAt, 10);
  assert.equal(d.pairs[0]!.updatedAt, 20);
  assert.equal(d.pairs[0]!.colorA.colorId, 'hijau-olive');
  assert.equal(pairKey('b', 'a'), pairKey('a', 'b'));
  assert.ok(findPair(d, 'khaki', 'hijau-olive'));
});

test('a color cannot pair with itself', () => {
  assert.throws(() => savePair(EMPTY_DNA, { a: c('biru'), b: c('biru'), status: 'difficult', source: 'manual' }, 'p', 1));
});

test('editing changes the colors; landing on another pair merges them', () => {
  let d = savePair(EMPTY_DNA, { a: c('biru'), b: c('ungu'), status: 'difficult', source: 'manual' }, 'p1', 1);
  d = savePair(d, { a: c('khaki'), b: c('hijau-olive'), status: 'difficult', source: 'manual' }, 'p2', 2);
  d = savePair(d, { id: 'p1', a: c('khaki'), b: c('ungu'), status: 'difficult', source: 'manual' }, 'x', 3);
  assert.equal(d.pairs.length, 2);
  assert.equal(findPair(d, 'biru', 'ungu'), undefined);
  d = savePair(d, { id: 'p1', a: c('khaki'), b: c('hijau-olive'), status: 'difficult', source: 'manual' }, 'x', 4);
  assert.equal(d.pairs.length, 1);
});

test('feedback "tidak terlalu sulit" updates an existing difficult pair instead of adding one', () => {
  let d = savePair(EMPTY_DNA, { a: c('biru'), b: c('ungu'), status: 'difficult', source: 'manual' }, 'p1', 1);
  d = savePair(d, { a: c('ungu'), b: c('biru'), status: 'not_difficult', source: 'comparison_feedback' }, 'p2', 2);
  assert.equal(d.pairs.length, 1);
  assert.equal(d.pairs[0]!.status, 'not_difficult');
  assert.equal(difficultCount(d), 0);
  assert.equal(partnersFor(d, 'biru').length, 0);
});

test('context uses only recorded difficult pairs, exact ids, at most two', () => {
  let d = EMPTY_DNA;
  assert.equal(statementFor(d, c('hijau-olive')), null);
  d = savePair(d, { a: c('hijau-olive'), b: c('khaki'), status: 'difficult', source: 'manual' }, 'p1', 1);
  d = savePair(d, { a: c('hijau-olive'), b: c('biru'), status: 'difficult', source: 'manual' }, 'p2', 2);
  d = savePair(d, { a: c('hijau-olive'), b: c('ungu'), status: 'difficult', source: 'manual' }, 'p3', 3);
  assert.deepEqual(partnersFor(d, 'hijau-olive').map((p) => p.name), ['Ungu', 'Biru']);
  assert.equal(partnersFor(d, 'khaki')[0]!.name, 'Hijau olive');
  assert.equal(partnersFor(d, 'ungu').length, 1);
  assert.match(statementFor(d, c('khaki'))!, /^Kamu sebelumnya menandai Khaki dan Hijau olive sebagai warna yang sulit dibedakan\.$/);
  assert.equal(statementFor(setIncludeNotes(d, false, 5), c('khaki')), null);
  assert.equal(partnersFor(d, 'tidak-ada').length, 0);
});

test('remove, clear keep preferences; insights state facts only', () => {
  let d = savePair(EMPTY_DNA, { a: c('biru'), b: c('ungu'), status: 'difficult', source: 'manual' }, 'p1', 1);
  d = savePair(d, { a: c('khaki'), b: c('ungu'), status: 'difficult', source: 'manual' }, 'p2', 2);
  d = setIncludeNotes(d, false, 3);
  assert.match(insights(d)[0]!, /menandai 2 pasangan/);
  assert.match(insights(d)[1]!, /dimatikan/);
  assert.equal(removePair(d, 'p1', 4).pairs.length, 1);
  const cleared = clearPairs(d, 5);
  assert.equal(cleared.pairs.length, 0);
  assert.equal(cleared.preferences.includePersonalNotes, false);
  assert.match(insights(cleared)[0]!, /Belum ada/);
  assert.ok(!insights(d).join(' ').match(/belajar|mendiagnosis|skor|persen/i));
});

test('parseDna: broken storage is empty, bad records dropped, idempotent, lossy detected', () => {
  assert.deepEqual(parseDna(null), EMPTY_DNA);
  assert.deepEqual(parseDna('{oops'), EMPTY_DNA);
  const good = savePair(EMPTY_DNA, { a: c('biru'), b: c('ungu'), status: 'difficult', source: 'manual' }, 'p1', 1);
  const raw = JSON.stringify({
    ...good,
    pairs: [...good.pairs, good.pairs[0], { id: 'x' }, { ...good.pairs[0], id: 'self', colorB: good.pairs[0]!.colorA }, { ...good.pairs[0], id: 'rev', colorA: good.pairs[0]!.colorB, colorB: good.pairs[0]!.colorA }],
  });
  const parsed = parseDna(raw);
  assert.equal(parsed.pairs.length, 1);
  assert.deepEqual(parseDna(JSON.stringify(parsed)), parsed);
  assert.equal(isLossyDna(raw, parsed), true);
  assert.equal(isLossyDna(JSON.stringify(parsed), parsed), false);
  assert.equal(isLossyDna('{oops', EMPTY_DNA), true);
  assert.equal(parseDna(JSON.stringify({ pairs: [], preferences: {} })).preferences.includePersonalNotes, true);
});
