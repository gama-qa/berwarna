import assert from 'node:assert/strict';
import test from 'node:test';

import { visionProfileSummary } from '../constants/profiles.ts';
import { AVATAR_IDS, DEFAULT_IDENTITY, parseIdentity, startupRoute, validateDisplayName } from '../services/personalIdentity.ts';
import { makeMeta, parseProfileMeta, resolveProfileRecord } from '../services/personalMemory.ts';

test('an absent, malformed or incomplete identity reads with safe defaults', () => {
  for (const raw of [null, '{', 'null', '0', '{}', '{"displayName":42,"avatarId":"old-id"}']) {
    assert.deepEqual(parseIdentity(raw), DEFAULT_IDENTITY);
  }
  assert.equal(new Set(AVATAR_IDS).size, 8);
});

test('saved display names are trimmed and Unicode names remain intact', () => {
  const stored = { displayName: '  María 李𠀀  ', avatarId: 'orbit', profileSetupCompleted: true, updatedAt: 23 };
  assert.deepEqual(parseIdentity(JSON.stringify(stored)), { ...stored, displayName: 'María 李𠀀' });
  assert.equal(validateDisplayName('𠀀'.repeat(30)), null);
  assert.match(validateDisplayName('𠀀'.repeat(31))!, /30/);
  assert.match(validateDisplayName('Ayu\nPutri')!, /satu baris/);
  assert.equal(validateDisplayName('  '), null);
});

test('a skipped identity stays completed even with a missing or outdated avatar', () => {
  const stored = { displayName: '', avatarId: 'old-id', profileSetupCompleted: true };
  const identity = parseIdentity(JSON.stringify(stored));
  assert.deepEqual(identity, { ...DEFAULT_IDENTITY, profileSetupCompleted: true });
  assert.equal(startupRoute(false, false, identity.profileSetupCompleted), '/screening');
});

test('startup keeps completed profiles and resumes older users still in screening', () => {
  assert.equal(startupRoute(false, false, false), '/onboarding');
  assert.equal(startupRoute(true, false, false), '/screening');
  assert.equal(startupRoute(true, true, false), '/home');
  assert.equal(startupRoute(false, true, false), '/home');
});

test('vision summaries preserve manual selections and distinguish screening outcomes from a missing result', () => {
  assert.equal(visionProfileSummary(resolveProfileRecord('protan', null)).label, 'Protan');
  assert.equal(visionProfileSummary(resolveProfileRecord('deutan', null)).origin, 'Dipilih sendiri');
  assert.equal(visionProfileSummary(resolveProfileRecord('tritan', null)).label, 'Tritan');
  assert.equal(visionProfileSummary(resolveProfileRecord('unknown', null)).label, 'Belum tahu');
  const normal = makeMeta('normal', { source: 'screening', outcome: 'no_indication' }, 1);
  assert.match(visionProfileSummary(resolveProfileRecord('normal', normal)).label, /Tidak ada indikasi/);
  const inconclusive = makeMeta('unknown', { source: 'screening', outcome: 'inconclusive' }, 2);
  const record = resolveProfileRecord('unknown', parseProfileMeta(JSON.stringify(inconclusive), 'unknown'));
  assert.equal(record.profile, 'unknown');
  assert.equal(record.confirmed, false);
  assert.match(visionProfileSummary(record).label, /belum bisa menentukan/);
});
