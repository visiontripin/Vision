// @ts-check
// Internal validation for a future private album draft. This module does not
// persist albums, create upload URLs, or authorize publication.
import { PlatformAuthError } from './auth-crypto.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_ALBUM_TRACKS = 100;

function invalid(message) { return new PlatformAuthError('invalid_input', 400, message); }

/**
 * Validate already-server-loaded track records, never raw owner IDs from a client.
 * The owner must manage every selected track; admin bypass is intentionally absent.
 * A published/in-review track must not be silently repackaged as a draft.
 * @param {{id: string}|null} actor
 * @param {{title: unknown, artistDisplay: unknown, tracks: unknown}} input
 * @returns {{title: string, artistDisplay: string, tracks: {id: string, position: number}[], visibility: 'private'}}
 */
export function validateAlbumDraft(actor, input) {
  if (!actor || typeof actor.id !== 'string' || !UUID.test(actor.id)) throw new PlatformAuthError('invalid_access_token', 401, 'Authentication required.');
  if (!input || typeof input.title !== 'string' || input.title.trim().length < 1 || input.title.trim().length > 300) throw invalid('Album title must be between 1 and 300 characters.');
  if (typeof input.artistDisplay !== 'string' || input.artistDisplay.trim().length < 1 || input.artistDisplay.trim().length > 300) throw invalid('Artist name must be between 1 and 300 characters.');
  if (!Array.isArray(input.tracks) || input.tracks.length < 1 || input.tracks.length > MAX_ALBUM_TRACKS) throw invalid(`An album must contain between 1 and ${MAX_ALBUM_TRACKS} tracks.`);
  const seen = new Set();
  const tracks = input.tracks.map((track, index) => {
    if (!track || typeof track !== 'object' || typeof track.id !== 'string' || !UUID.test(track.id)) throw invalid('Invalid track identifier.');
    if (typeof track.ownerId !== 'string' || track.ownerId.toLowerCase() !== actor.id.toLowerCase()) throw new PlatformAuthError('not_found', 404, 'Track not found.');
    const id = track.id.toLowerCase();
    if (seen.has(id)) throw invalid('An album cannot contain the same track more than once.');
    if (track.status !== 'quarantine' || track.visibility !== 'private') throw invalid('Only private quarantined tracks can be added to a draft.');
    seen.add(id);
    return { id, position: index + 1 };
  });
  return { title: input.title.trim(), artistDisplay: input.artistDisplay.trim(), tracks, visibility: 'private' };
}
