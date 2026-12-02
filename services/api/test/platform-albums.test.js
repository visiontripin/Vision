import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MAX_ALBUM_TRACKS, validateAlbumDraft } from '../src/platform/albums.js';

const actor = { id: randomUUID() };
const track = (overrides = {}) => ({ id: randomUUID(), ownerId: actor.id, status: 'quarantine', visibility: 'private', ...overrides });
const input = (tracks = [track()]) => ({ title: ' Test album ', artistDisplay: ' Artist ', tracks });

test('private album draft preserves ordered tracks without modifying input', () => {
  const first = track(), second = track();
  const original = input([first, second]);
  const result = validateAlbumDraft(actor, original);
  assert.deepEqual(result, { title: 'Test album', artistDisplay: 'Artist', tracks: [{ id: first.id, position: 1 }, { id: second.id, position: 2 }], visibility: 'private' });
  assert.equal(original.title, ' Test album ');
  assert.equal(first.position, undefined);
});

test('requires authentication and rejects another owner without exposing it', () => {
  assert.throws(() => validateAlbumDraft(null, input()), error => error.code === 'invalid_access_token' && error.status === 401);
  assert.throws(() => validateAlbumDraft(actor, input([track({ ownerId: randomUUID() })])), error => error.code === 'not_found' && error.status === 404);
});

test('rejects duplicates, public tracks, malformed fields and oversized albums', () => {
  const one = track();
  for (const invalid of [input([]), input([one, { ...one, id: one.id.toUpperCase() }]), input([track({ status: 'published', visibility: 'public' })]), input([track({ status: 'in_review' })]), input(Array.from({ length: MAX_ALBUM_TRACKS + 1 }, () => track())), { ...input(), title: ' ' }, { ...input(), artistDisplay: 'x'.repeat(301) }]) {
    assert.throws(() => validateAlbumDraft(actor, invalid), error => error.code === 'invalid_input' && error.status === 400);
  }
});
