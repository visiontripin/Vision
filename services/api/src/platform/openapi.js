export const PLATFORM_OPENAPI = {
  openapi: '3.1.0',
  info: {
    title: 'Vision Platform API',
    version: '2.0.0',
    description: 'Isolated server-side identity, catalog, moderation, and rights-claims contract. Registration is closed by default.',
  },
  paths: {
    '/api/v2/health': {
      get: {
        operationId: 'platformHealth',
        responses: {
          200: {
            description: 'Database, required platform schema migration, and Redis rate-limit store are ready.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PlatformHealthResponse' } } },
          },
          503: {
            description: 'Database, required platform schema migration, or Redis rate-limit store is not ready.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PlatformHealthResponse' } } },
          },
        },
      },
    },
    '/api/v2/openapi.json': {
      get: { operationId: 'getPlatformOpenApi', responses: { 200: { description: 'This OpenAPI document.' } } },
    },
    '/api/v2/auth/register-invited': {
      post: { operationId: 'registerInvitedAccount', description: 'Experimental, disabled by default. A self-selected account and bounded quota are created atomically only with a valid, unexpired, single-use registration invitation. This does not grant album access.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, required: ['email', 'password', 'displayName', 'invitationCode'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 12 }, displayName: { type: 'string', minLength: 1, maxLength: 120 }, invitationCode: { type: 'string', minLength: 43, maxLength: 43 } } } } } }, responses: { 201: { description: 'Account created; response includes short-lived access and refresh tokens.' }, 400: { description: 'Invalid input.' }, 403: { description: 'Feature disabled or invitation invalid, expired or consumed.' }, 409: { description: 'Email already in use.' } } },
    },
    '/api/v2/auth/register': {
      post: {
        operationId: 'registerWithPassword',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/RegisterRequest' } } },
        },
        responses: {
          201: { description: 'Account and initial tokens created.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } } } },
          400: { description: 'Invalid registration input.' },
          403: { description: 'Registration is disabled.' },
          409: { description: 'Email is already registered.' },
        },
      },
    },
    '/api/v2/auth/login': {
      post: {
        operationId: 'loginWithPassword',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } },
        },
        responses: {
          200: { description: 'Authentication tokens issued.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } } } },
          401: { description: 'Invalid credentials.' },
        },
      },
    },
    '/api/v2/auth/refresh': {
      post: {
        operationId: 'rotateRefreshToken',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/RefreshRequest' } } },
        },
        responses: {
          200: { description: 'Refresh token rotated.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } } } },
          401: { description: 'Invalid, expired, or replayed refresh token.' },
        },
      },
    },
    '/api/v2/auth/logout': {
      post: {
        operationId: 'revokeRefreshToken',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/RefreshRequest' } } },
        },
        responses: { 200: { description: 'Refresh session revoked.' } },
      },
    },
    '/api/v2/me': {
      get: {
        operationId: 'getCurrentUser',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Current active user.', content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } } },
          401: { description: 'Missing or invalid bearer token.' },
        },
      },
      patch: {
        operationId: 'updateCurrentUserProfile',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ProfilePatch' } } },
        },
        responses: {
          200: { description: 'Updated profile.', content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } } },
          400: { description: 'Invalid profile input.' },
          401: { description: 'Missing or invalid bearer token.' },
        },
      },
    },
    '/api/v2/me/artist': {
      post: {
        operationId: 'createArtistProfile',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ArtistProfileRequest' } } },
        },
        responses: {
          201: { description: 'Artist profile created after explicit acknowledgement.' },
          400: { description: 'Invalid input or rights acknowledgement missing.' },
          401: { description: 'Missing or invalid bearer token.' },
          409: { description: 'Profile or stage name already exists.' },
        },
      },
    },
    '/api/v2/moderation/queue': {
      get: {
        operationId: 'listModerationQueue',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'assigned', 'escalated'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, maximum: 100000, default: 0 } },
        ],
        responses: {
          200: {
            description: 'Open moderation tasks; moderator/admin role required.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['items'],
                  properties: {
                    items: { type: 'array', items: { $ref: '#/components/schemas/ModerationItem' } },
                  },
                },
              },
            },
          },
          401: { description: 'Missing or invalid bearer token.' },
          403: { description: 'Moderator/admin role required.' },
        },
      },
    },
    '/api/v2/moderation/{id}/decision': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'decideModeration', security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ModerationDecision' } } } },
        responses: {
          200: {
            description: 'Decision recorded and track state changed atomically.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ModerationDecisionResponse' } } },
          },
          401: { description: 'Missing or invalid bearer token.' }, 403: { description: 'Moderator/admin role required.' },
          409: { description: 'Stale item, unresolved rights claim, or invalid state transition.' },
        },
      },
    },
    '/api/v2/claims': {
      post: {
        operationId: 'createRightsClaim',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RightsClaimRequest' } } } },
        responses: {
          201: {
            description: 'Rights claim created; a public or in-review track is immediately hidden.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/RightsClaim' } } },
          },
          400: { description: 'Invalid notice.' }, 404: { description: 'Track not found.' },
        },
      },
    },
    '/api/v2/claims/{id}/counter': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'fileCounterNotice', security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CounterNoticeRequest' } } } },
        responses: {
          200: {
            description: 'Owner counter-notice recorded; track remains unavailable pending review.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/CounterNoticeResponse' } } },
          },
          401: { description: 'Missing or invalid bearer token.' }, 403: { description: 'Only the track owner/admin can counter.' },
          404: { description: 'Claim not found.' }, 409: { description: 'Claim is not open.' },
        },
      },
    },
    '/api/v2/admin/claims': {
      get: {
        operationId: 'listRightsClaims', security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'accepted', 'rejected', 'counter_notice'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, maximum: 100000, default: 0 } },
        ],
        responses: {
          200: {
            description: 'Rights registry including claimant contact, admin only.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/RightsClaimsPage' } } },
          },
          401: { description: 'Missing or invalid bearer token.' }, 403: { description: 'Admin role required.' },
        },
      },
    },
    '/api/v2/catalog': {
      get: {
        operationId: 'listPublicCatalog',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 120 } },
          { name: 'genre', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'mood', in: 'query', schema: { type: 'string', maxLength: 50 } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['recent', 'relevance', 'popular', 'title'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, maximum: 100000, default: 0 } },
        ],
        responses: {
          200: { description: 'Only published, public and rights-confirmed tracks.', content: { 'application/json': { schema: { $ref: '#/components/schemas/CatalogPage' } } } },
          400: { description: 'Invalid search or pagination input.' },
        },
      },
    },
    '/api/v2/playback/sessions': {
      post: {
        operationId: 'createPlaybackSession', security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PlaybackSessionRequest' } } },
        },
        responses: {
          201: { description: 'Persisted one-hour HMAC capability bound to the authenticated user, session, and playable track; the owner may revoke it. It is not proof of actual listening.', content: { 'application/json': { schema: { $ref: '#/components/schemas/PlaybackSessionResponse' } } } },
          400: { description: 'Invalid playback-session request.' },
          401: { description: 'Missing or invalid bearer token.' },
          404: { description: 'Track is not currently playable.' },
        },
      },
    },
    '/api/v2/playback/sessions/{sessionId}/revoke': {
      parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'revokePlaybackSession', security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Owned playback session revoked; repeated revocation is idempotent.', content: { 'application/json': { schema: { $ref: '#/components/schemas/PlaybackSessionRevokeResponse' } } } },
          401: { description: 'Missing or invalid bearer token.' },
          404: { description: 'Playback session not found or not owned by the authenticated user.' },
        },
      },
    },
    '/api/v2/events': {
      post: {
        operationId: 'ingestPlayEvents', security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PlayEventBatch' } } },
        },
        responses: {
          202: { description: 'Privacy-minimal events validated against published track metadata and an active persisted playback session; repeated event ids and duplicate play_30s milestones per session are ignored.', content: { 'application/json': { schema: { $ref: '#/components/schemas/PlayEventBatchResponse' } } } },
          400: { description: 'Invalid event batch, impossible playback position, or duration inconsistent with the published track.' },
          401: { description: 'Missing bearer token or invalid/expired/revoked playback capability.' },
          404: { description: 'A referenced track is not publicly available.' },
          413: { description: 'Event JSON batch exceeds the 256 KiB request limit.' },
        },
      },
    },
    '/api/v2/recommendations': {
      get: {
        operationId: 'getRecommendations', security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'genre', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'mood', in: 'query', schema: { type: 'string', maxLength: 50 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: { description: 'Deterministic rights-filtered candidate ranking for the authenticated user.', content: { 'application/json': { schema: { $ref: '#/components/schemas/RecommendationsResponse' } } } },
          400: { description: 'Invalid filter or limit.' }, 401: { description: 'Missing or invalid bearer token.' },
        },
      },
    },
    '/api/v2/radio/session': {
      post: {
        operationId: 'startRadioSession', security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RadioSessionRequest' } } } },
        responses: {
          201: { description: 'Private server-side music-only schedule; ads and editorial segments remain disabled.', content: { 'application/json': { schema: { $ref: '#/components/schemas/RadioSessionResponse' } } } },
          401: { description: 'Missing or invalid bearer token.' }, 503: { description: 'Private media storage is unavailable.' },
        },
      },
    },
    '/api/v2/radio/{sessionId}/next': {
      parameters: [
        { name: 'sessionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'ahead', in: 'query', schema: { type: 'integer', minimum: 60, maximum: 900, default: 900 } },
      ],
      get: {
        operationId: 'getRadioSchedule', security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Owner-scoped schedule window with short-lived private media URLs.', content: { 'application/json': { schema: { $ref: '#/components/schemas/RadioSchedule' } } } },
          401: { description: 'Missing or invalid bearer token.' }, 404: { description: 'Radio session not found.' },
          409: { description: 'Radio session is no longer active.' },
        },
      },
    },
    '/api/v2/radio/{sessionId}/skip': {
      parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'skipRadioSegment', security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RadioSkipRequest' } } } },
        responses: {
          200: { description: 'Skip feedback saved and the remaining schedule refreshed.' },
          401: { description: 'Missing or invalid bearer token.' }, 404: { description: 'Session or segment not found.' },
        },
      },
    },
    '/api/v2/radio/{sessionId}/feedback': {
      parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'recordRadioFeedback', security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RadioFeedbackRequest' } } } },
        responses: {
          200: { description: 'Owner feedback recorded for one scheduled segment.' },
          400: { description: 'Unsupported feedback reaction.' }, 401: { description: 'Missing or invalid bearer token.' },
          404: { description: 'Session or segment not found.' },
        },
      },
    },
    '/api/v2/voice/render': {
      post: {
        operationId: 'renderRadioScript', security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/VoiceRenderRequest' } } } },
        responses: {
          200: { description: 'Signed private URL for a cached or generated active radio script.', content: { 'application/json': { schema: { $ref: '#/components/schemas/VoiceRenderResponse' } } } },
          400: { description: 'Unsupported voice id or invalid input.' }, 401: { description: 'Missing or invalid bearer token.' },
          403: { description: 'Moderator/admin role required.' }, 404: { description: 'Active script not found.' },
          503: { description: 'No TTS provider has been configured.' },
        },
      },
    },
    '/api/v2/album-drafts': {
      get: {
        operationId: 'listPrivateAlbumDrafts', security: [{ bearerAuth: [] }],
        description: 'Experimental, disabled by default. Owner-only keyset pagination in descending creation time and ID order. The cursor is the ID of an existing owned draft; if deleted, restart pagination. Concurrent changes are not a snapshot.',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Page of private draft summaries.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AlbumDraftPage' } } } }, 400: { description: 'Invalid query or unavailable cursor.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled.' } },
      },
      post: {
        operationId: 'createPrivateAlbumDraft', security: [{ bearerAuth: [] }],
        description: 'Experimental; disabled in deployed configuration. Creates a private draft from existing owned quarantined tracks, not a batch upload or publication. Repeated requests conflict rather than being idempotent.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AlbumDraftCreate' } } } },
        responses: {
          201: { description: 'Private draft created.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AlbumDraftCreated' } } } },
          400: { description: 'Invalid metadata or track state.' }, 401: { description: 'Authentication required.' },
          404: { description: 'Feature disabled or track not found.' }, 409: { description: 'A track already belongs to a draft.' },
        },
      },
    },
    '/api/v2/album-drafts/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        operationId: 'getPrivateAlbumDraft', security: [{ bearerAuth: [] }],
        description: 'Owner-only experimental read. Track status and visibility can change independently and do not imply album publication.',
        responses: { 200: { description: 'Private draft and current track states.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AlbumDraft' } } } }, 400: { description: 'Invalid ID.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or draft not found.' } },
      },
      delete: {
        operationId: 'deletePrivateAlbumDraft', security: [{ bearerAuth: [] }],
        description: 'Owner-only experimental deletion; tracks and media are not deleted.',
        responses: { 200: { description: 'Draft deleted.', content: { 'application/json': { schema: { type: 'object', required: ['ok'], properties: { ok: { const: true } } } } } }, 400: { description: 'Invalid ID.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or draft not found.' } },
      },
    },
    '/api/v2/album-drafts/{id}/cover': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      put: { operationId: 'putPrivateAlbumCover', security: [{ bearerAuth: [] }], description: 'Experimental and disabled by default. Owner sends a PNG, JPEG or WebP (max 8 MiB); server decodes and stores a bounded, metadata-stripped JPEG in private storage, charged to quota.', requestBody: { required: true, content: { 'image/png': { schema: { type: 'string', format: 'binary' } }, 'image/jpeg': { schema: { type: 'string', format: 'binary' } }, 'image/webp': { schema: { type: 'string', format: 'binary' } } } }, responses: { 200: { description: 'Private cover stored.', content: { 'application/json': { schema: { type: 'object', required: ['contentType', 'sizeBytes'], properties: { contentType: { const: 'image/jpeg' }, sizeBytes: { type: 'integer' } } } } } }, 400: { description: 'Invalid image.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or album not found.' }, 413: { description: 'Input or storage quota exceeded.' } } },
      get: { operationId: 'getPrivateAlbumCover', security: [{ bearerAuth: [] }], responses: { 200: { description: 'Owner-only JPEG.', content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or cover unavailable.' } } },
    },
    '/api/v2/shared-albums/{id}/cover': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { operationId: 'getAccountSharedAlbumCover', security: [{ bearerAuth: [] }], description: 'Experimental and disabled by default. Returns cover only for a granted account while the entire album is eligible.', responses: { 200: { description: 'Private JPEG.', content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or cover unavailable.' } } },
    },
    '/api/v2/album-drafts/{id}/audience': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: { operationId: 'setAlbumAudience', security: [{ bearerAuth: [] }], description: 'Owner sets an album private or available to registered users. Registered audience requires a cover and explicit rights confirmation. Existing grants persist when returning to private.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, required: ['audience'], properties: { audience: { type: 'string', enum: ['private', 'registered'] }, rightsConfirmed: { type: 'boolean' } } } } } }, responses: { 200: { description: 'Audience updated.', content: { 'application/json': { schema: { type: 'object', required: ['audience'], properties: { audience: { type: 'string', enum: ['private', 'registered'] } } } } } }, 400: { description: 'Invalid input or rights not confirmed.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Album or cover unavailable.' } } },
    },
    '/api/v2/album-drafts/{id}/access': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'grantPrivateAlbumAccountAccess', security: [{ bearerAuth: [] }],
        description: 'Experimental and disabled by default. Owner grants an existing active account temporary access after confirming rights; no public publication.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AlbumAccountGrantRequest' } } } },
        responses: { 200: { description: 'Access granted or renewed.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AlbumAccountGrant' } } } }, 400: { description: 'Invalid input or rights not confirmed.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled, album or account not found.' } },
      },
      delete: {
        operationId: 'revokePrivateAlbumAccessByEmail', security: [{ bearerAuth: [] }],
        description: 'Owner revokes access for an existing recipient by email without putting the email in the URL.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, required: ['recipientEmail'], properties: { recipientEmail: { type: 'string', format: 'email' } } } } } },
        responses: { 200: { description: 'Access revoked.' }, 400: { description: 'Invalid input.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or access not found.' } },
      },
    },
    '/api/v2/album-drafts/{id}/access/{recipientId}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'recipientId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      delete: {
        operationId: 'revokePrivateAlbumAccountAccess', security: [{ bearerAuth: [] }],
        description: 'Experimental owner-only revocation. Already issued media URLs remain valid for up to 60 seconds; bytes already received cannot be recalled.',
        responses: { 200: { description: 'Access revoked.' }, 400: { description: 'Invalid identifier.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or access not found.' } },
      },
    },
    '/api/v2/shared-albums': {
      get: { operationId: 'listAccountSharedAlbums', security: [{ bearerAuth: [] }], description: 'Experimental, disabled by default. Lists registered-audience albums and privately granted albums whose tracks are ready and eligible.', parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } }, { name: 'after', in: 'query', schema: { type: 'string', format: 'uuid' } }], responses: { 200: { description: 'Private account-scoped album page.' }, 400: { description: 'Invalid list parameters.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled.' } } },
    },
    '/api/v2/shared-albums/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        operationId: 'getAccountSharedAlbum', security: [{ bearerAuth: [] }],
        description: 'Experimental, disabled by default. The specifically granted active account may read metadata only when the entire private album is processed and eligible.',
        responses: { 200: { description: 'Shared album metadata.', content: { 'application/json': { schema: { $ref: '#/components/schemas/AccountSharedAlbum' } } } }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or album unavailable.' } },
      },
    },
    '/api/v2/shared-albums/{id}/tracks/{trackId}/media': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'trackId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        operationId: 'getAccountSharedAlbumMedia', security: [{ bearerAuth: [] }],
        description: 'Experimental, disabled by default. Rechecks the entire album and grants a short-lived URL for its processed AAC/Opus variant. Revocation does not invalidate a URL already issued; it remains usable for up to 60 seconds.',
        parameters: [{ name: 'codec', in: 'query', schema: { type: 'string', enum: ['auto', 'aac', 'opus'], default: 'auto' } }, { name: 'transport', in: 'query', schema: { type: 'string', enum: ['proxy'] }, description: 'Use same-origin streaming with permission rechecked for each request.' }],
        responses: { 200: { description: 'Short-lived private media URL.', content: { 'application/json': { schema: { $ref: '#/components/schemas/TrackMediaResponse' } } } }, 400: { description: 'Invalid codec.' }, 401: { description: 'Authentication required.' }, 404: { description: 'Feature disabled or album or media unavailable.' }, 503: { description: 'Storage is unavailable.' } },
      },
    },
    '/api/v2/shared-albums/{id}/tracks/{trackId}/stream': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'trackId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { operationId: 'streamAccountSharedAlbumTrack', description: 'Experimental, disabled by default. Stream ticket is scoped to one account and track and obtained through the authenticated media endpoint. Access and active account are rechecked per request; in-flight bytes cannot be recalled. Do not log or share the ticket.', parameters: [{ name: 'ticket', in: 'query', required: true, schema: { type: 'string' } }, { name: 'Range', in: 'header', schema: { type: 'string' }, description: 'Single byte range.' }], responses: { 200: { description: 'Full audio.' }, 206: { description: 'Requested byte range.' }, 404: { description: 'Feature disabled or ticket, grant or media unavailable.' }, 416: { description: 'Invalid or unsatisfiable range.' } } },
    },
    '/api/v2/uploads': {
      post: {
        operationId: 'createUploadIntent', security: [{ bearerAuth: [] }],
        parameters: [{
          name: 'Idempotency-Key', in: 'header', required: false,
          schema: { type: 'string', minLength: 1, maxLength: 200 },
        }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UploadIntentRequest' } } },
        },
        responses: {
          201: { description: 'Private, short-lived upload intent; media remains quarantined.', content: { 'application/json': { schema: { $ref: '#/components/schemas/UploadIntentResponse' } } } },
          400: { description: 'Invalid upload metadata.' }, 401: { description: 'Missing or invalid bearer token.' },
          403: { description: 'Uploads are disabled, caller is not an artist, or quota is unconfigured.' },
          413: { description: 'Upload size exceeds the allowed limit or quota.' },
          429: { description: 'Monthly upload quota is exhausted.' }, 503: { description: 'Private object storage is unavailable.' },
        },
      },
    },
    '/api/v2/uploads/{id}/content': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      put: { operationId: 'uploadPrivateIntentContent', security: [{ bearerAuth: [] }], description: 'Experimental and disabled by default. Same-origin upload of exactly the intent size and declared audio type; the intent must still be pending. A Content-Length is required.', requestBody: { required: true, content: { 'audio/mpeg': { schema: { type: 'string', format: 'binary' } }, 'audio/mp4': { schema: { type: 'string', format: 'binary' } }, 'audio/ogg': { schema: { type: 'string', format: 'binary' } } } }, responses: { 200: { description: 'Bytes copied to private quarantine storage; complete the intent separately.' }, 400: { description: 'Size or type mismatch.' }, 401: { description: 'Authentication required.' }, 403: { description: 'Caller does not own the intent.' }, 404: { description: 'Feature disabled or intent not found.' }, 409: { description: 'Intent expired or already completed.' } } },
    },
    '/api/v2/uploads/{id}/complete': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'completeUploadIntent', security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Object integrity verified and an idempotent ingest request recorded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/UploadCompleteResponse' } } } },
          401: { description: 'Missing or invalid bearer token.' }, 403: { description: 'Caller does not own the upload.' },
          404: { description: 'Upload intent not found.' }, 409: { description: 'Upload is missing, expired, or does not match the declared metadata.' },
        },
      },
    },
    '/api/v2/tracks/{id}/publish': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        operationId: 'requestTrackPublication', security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PublishRequest' } } } },
        responses: {
          202: {
            description: 'Track moved to private in-review state.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/TrackSubmission' } } },
          },
          400: { description: 'Rights acknowledgement is required.' }, 401: { description: 'Missing or invalid bearer token.' },
          403: { description: 'Caller does not own the track.' }, 404: { description: 'Track not found.' },
          409: { description: 'Track is not submittable or a rights claim is open.' },
        },
      },
    },
    '/api/v2/tracks/{id}/media': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        operationId: 'getTrackMediaUrl',
        parameters: [{ name: 'codec', in: 'query', schema: { type: 'string', enum: ['auto', 'opus', 'aac', 'original'], default: 'auto' } }],
        responses: {
          200: { description: 'Short-lived signed URL after visibility, moderation and rights checks.', content: { 'application/json': { schema: { $ref: '#/components/schemas/TrackMediaResponse' } } } },
          404: { description: 'Track or media is not available.' },
          503: { description: 'Private media storage is unavailable.' },
        },
      },
    },
    '/api/v2/tracks/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        operationId: 'getTrack',
        responses: {
          200: { description: 'Public track or an owner/admin-only private track.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Track' } } } },
          404: { description: 'Track not found or not visible to this user.' },
        },
      },
      patch: {
        operationId: 'updateTrackMetadata',
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TrackPatch' } } } },
        responses: {
          200: { description: 'Metadata updated; a published track is made private and queued for review.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Track' } } } },
          400: { description: 'Invalid metadata.' },
          401: { description: 'Missing or invalid bearer token.' },
          403: { description: 'Caller does not own the track.' },
          404: { description: 'Track not found.' },
          409: { description: 'Track is taken down.' },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'VisionAccessToken' },
    },
    schemas: {
      AlbumAccountGrantRequest: { type: 'object', additionalProperties: false, required: ['rightsConfirmed', 'durationDays'], oneOf: [{ required: ['recipientId'] }, { required: ['recipientEmail'] }], properties: { recipientId: { type: 'string', format: 'uuid' }, recipientEmail: { type: 'string', format: 'email' }, rightsConfirmed: { const: true }, durationDays: { type: 'integer', minimum: 1, maximum: 30 } } },
      AlbumAccountGrant: { type: 'object', required: ['albumId', 'recipientId', 'rightsConfirmedAt', 'expiresAt'], properties: { albumId: { type: 'string', format: 'uuid' }, recipientId: { type: 'string', format: 'uuid' }, rightsConfirmedAt: { type: 'string', format: 'date-time' }, expiresAt: { type: 'string', format: 'date-time' } } },
      AccountSharedAlbum: { type: 'object', required: ['id', 'title', 'artistDisplay', 'tracks'], properties: { id: { type: 'string', format: 'uuid' }, title: { type: 'string' }, artistDisplay: { type: 'string' }, tracks: { type: 'array', items: { type: 'object', required: ['id', 'position', 'title'], properties: { id: { type: 'string', format: 'uuid' }, position: { type: 'integer' }, title: { type: 'string' } } } } } },
      AlbumDraftPage: {
        type: 'object', required: ['items', 'nextCursor'], properties: {
          items: { type: 'array', items: { type: 'object', required: ['id', 'title', 'artistDisplay', 'createdAt', 'updatedAt', 'visibility', 'audience'], properties: { id: { type: 'string', format: 'uuid' }, title: { type: 'string' }, artistDisplay: { type: 'string' }, createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' }, visibility: { const: 'private' }, audience: { type: 'string', enum: ['private', 'registered'] } } } },
          nextCursor: { type: ['string', 'null'], format: 'uuid' },
        },
      },
      AlbumDraftCreate: {
        type: 'object', additionalProperties: false, required: ['title', 'artistDisplay', 'trackIds'],
        properties: { title: { type: 'string', minLength: 1, maxLength: 300 }, artistDisplay: { type: 'string', minLength: 1, maxLength: 300 }, trackIds: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: { type: 'string', format: 'uuid' } } },
      },
      AlbumDraftCreated: {
        type: 'object', required: ['id', 'title', 'artistDisplay', 'createdAt', 'visibility', 'tracks'],
        properties: { id: { type: 'string', format: 'uuid' }, title: { type: 'string' }, artistDisplay: { type: 'string' }, createdAt: { type: 'string', format: 'date-time' }, visibility: { const: 'private' }, tracks: { type: 'array', items: { $ref: '#/components/schemas/AlbumDraftTrackPosition' } } },
      },
      AlbumDraftTrackPosition: { type: 'object', required: ['id', 'position'], properties: { id: { type: 'string', format: 'uuid' }, position: { type: 'integer', minimum: 1, maximum: 100 } } },
      AlbumDraft: {
        type: 'object', required: ['id', 'title', 'artistDisplay', 'createdAt', 'updatedAt', 'visibility', 'tracks'],
        properties: { id: { type: 'string', format: 'uuid' }, title: { type: 'string' }, artistDisplay: { type: 'string' }, createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' }, visibility: { const: 'private' }, tracks: { type: 'array', items: { type: 'object', required: ['id', 'position', 'status', 'visibility'], properties: { id: { type: 'string', format: 'uuid' }, position: { type: 'integer' }, status: { type: 'string' }, visibility: { type: 'string' } } } } },
      },

      PlatformHealthResponse: {
        type: 'object', additionalProperties: false,
        required: ['ok', 'service', 'schemaReady', 'migration', 'requiredMigration', 'rateLimitReady'],
        properties: {
          ok: { type: 'boolean' }, service: { const: 'vision-platform-api' },
          schemaReady: { type: 'boolean' }, migration: { type: ['string', 'null'] },
          requiredMigration: { type: 'string' }, rateLimitReady: { type: 'boolean' },
        },
      },
      RegisterRequest: {
        type: 'object', additionalProperties: false, required: ['email', 'password', 'displayName'],
        properties: {
          email: { type: 'string', format: 'email', maxLength: 254 },
          password: { type: 'string', minLength: 12, maxLength: 1024 },
          displayName: { type: 'string', minLength: 1, maxLength: 120 },
        },
      },
      LoginRequest: {
        type: 'object', additionalProperties: false, required: ['email', 'password'],
        properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', maxLength: 1024 } },
      },
      RefreshRequest: {
        type: 'object', additionalProperties: false, required: ['refreshToken'],
        properties: { refreshToken: { type: 'string', minLength: 43, maxLength: 43 } },
      },
      AuthResponse: {
        type: 'object', required: ['user', 'tokenType', 'accessToken', 'accessExpiresAt', 'accessExpiresIn', 'refreshToken', 'refreshExpiresAt'],
        properties: {
          user: { $ref: '#/components/schemas/User' }, tokenType: { const: 'Bearer' },
          accessToken: { type: 'string' }, accessExpiresAt: { type: 'string', format: 'date-time' },
          accessExpiresIn: { type: 'integer', const: 900 }, refreshToken: { type: 'string' },
          refreshExpiresAt: { type: 'string', format: 'date-time' },
        },
      },
      User: {
        type: 'object', required: ['id', 'email', 'displayName', 'role', 'locale', 'country', 'city', 'createdAt'],
        properties: {
          id: { type: 'string', format: 'uuid' }, email: { type: ['string', 'null'] },
          displayName: { type: 'string' }, role: { enum: ['listener', 'artist', 'moderator', 'admin'] },
          locale: { type: 'string' }, country: { type: ['string', 'null'] }, city: { type: ['string', 'null'] },
          createdAt: { type: ['string', 'null'], format: 'date-time' },
        },
      },
      ProfilePatch: {
        type: 'object', additionalProperties: false,
        properties: {
          displayName: { type: 'string', minLength: 1, maxLength: 120 },
          locale: { type: 'string', pattern: '^[a-z]{2}(-[A-Z]{2})?$' },
          country: { type: 'string', pattern: '^(?:[A-Za-z]{2})?$' }, city: { type: 'string', maxLength: 120 },
        },
        minProperties: 1,
      },
      ArtistProfileRequest: {
        type: 'object', additionalProperties: false, required: ['stageName', 'offerVersion', 'rightsConfirmed'],
        properties: {
          stageName: { type: 'string', minLength: 1, maxLength: 120 }, bio: { type: 'string', maxLength: 5000 },
          links: { type: 'array', maxItems: 10, items: { type: 'string', format: 'uri', pattern: '^https://', maxLength: 2048 } },
          offerVersion: { type: 'string', minLength: 1, maxLength: 100 }, rightsConfirmed: { const: true },
        },
      },
      CatalogPage: {
        type: 'object', required: ['items', 'total', 'limit', 'offset'],
        properties: {
          items: { type: 'array', items: { $ref: '#/components/schemas/Track' } },
          total: { type: 'integer', minimum: 0 }, limit: { type: 'integer' }, offset: { type: 'integer' },
        },
      },
      Track: {
        type: 'object', required: ['id', 'title', 'artist', 'album', 'genre', 'mood', 'durationMs', 'plays', 'publishedAt'],
        properties: {
          id: { type: 'string', format: 'uuid' }, title: { type: 'string' }, artist: { type: 'string' },
          album: { type: ['string', 'null'] }, genre: { type: ['string', 'null'] }, mood: { type: 'array', items: { type: 'string' } },
          durationMs: { type: ['integer', 'null'], minimum: 0 }, plays: { type: 'integer', minimum: 0 },
          publishedAt: { type: ['string', 'null'], format: 'date-time' }, ownerId: { type: 'string', format: 'uuid' },
          status: { type: 'string', enum: ['quarantine', 'in_review', 'published', 'rejected', 'taken_down'] },
          visibility: { type: 'string', enum: ['private', 'unlisted', 'public'] },
        },
      },
      PlaybackSessionRequest: {
        type: 'object', additionalProperties: false, required: ['trackId'],
        properties: { trackId: { type: 'string', format: 'uuid' } },
      },
      PlaybackSessionResponse: {
        type: 'object', additionalProperties: false,
        required: ['sessionId', 'trackId', 'playbackToken', 'expiresAt', 'expiresInSeconds'],
        properties: {
          sessionId: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          playbackToken: { type: 'string', minLength: 1, maxLength: 2048 },
          expiresAt: { type: 'string', format: 'date-time' }, expiresInSeconds: { type: 'integer', minimum: 1 },
        },
      },
      PlaybackSessionRevokeResponse: {
        type: 'object', additionalProperties: false, required: ['sessionId', 'revoked'],
        properties: { sessionId: { type: 'string', format: 'uuid' }, revoked: { const: true } },
      },
      PlayEventBatch: {
        type: 'object', additionalProperties: false, required: ['events'],
        properties: {
          events: {
            type: 'array', minItems: 1, maxItems: 100, items: {
              type: 'object', additionalProperties: false,
              required: ['eventId', 'trackId', 'sessionId', 'playbackToken', 'kind', 'source', 'occurredAt'],
              properties: {
                eventId: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
                sessionId: { type: 'string', format: 'uuid' }, playbackToken: { type: 'string', minLength: 1, maxLength: 2048 },
                kind: { type: 'string', enum: ['start', 'play_30s', 'finish', 'skip_early', 'repeat', 'segment_skip'] },
                positionMs: { type: 'integer', minimum: 0, maximum: 86400000 },
                durationMs: { type: 'integer', minimum: 0, maximum: 86400000 },
                source: { type: 'string', enum: ['wave', 'library', 'playlist', 'share', 'promo'] },
                device: { type: 'string', enum: ['web', 'mobile', 'desktop', 'unknown'] },
                occurredAt: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
      PlayEventBatchResponse: {
        type: 'object', required: ['accepted', 'duplicates'],
        properties: { accepted: { type: 'integer', minimum: 0 }, duplicates: { type: 'integer', minimum: 0 } },
      },
      RecommendationsResponse: {
        type: 'object', required: ['modelVersion', 'items', 'limit'],
        properties: {
          modelVersion: { type: 'string' }, limit: { type: 'integer' },
          items: {
            type: 'array', items: {
              type: 'object', required: ['id', 'title', 'artist', 'reason', 'score'],
              properties: {
                id: { type: 'string', format: 'uuid' }, title: { type: 'string' }, artist: { type: 'string' },
                album: { type: ['string', 'null'] }, genre: { type: ['string', 'null'] },
                mood: { type: 'array', items: { type: 'string' } }, durationMs: { type: ['integer', 'null'] },
                plays: { type: 'integer', minimum: 0 }, publishedAt: { type: ['string', 'null'], format: 'date-time' },
                reason: { type: 'string', enum: ['similar_sound', 'artist_affinity', 'genre_affinity', 'mood_affinity', 'fresh_for_you'] },
                score: { type: 'number' },
              },
            },
          },
        },
      },
      RadioSessionRequest: {
        type: 'object', additionalProperties: false,
        properties: { mood: { type: 'string', maxLength: 50 }, genre: { type: 'string', maxLength: 100 } },
      },
      RadioSessionResponse: {
        type: 'object', required: ['id', 'status', 'startedAt', 'mood', 'context', 'schedule', 'schedulerPolicy'],
        properties: {
          id: { type: 'string', format: 'uuid' }, status: { const: 'active' },
          startedAt: { type: 'string', format: 'date-time' }, mood: { type: ['string', 'null'] },
          context: { type: 'object' }, schedule: { $ref: '#/components/schemas/RadioSchedule' },
          schedulerPolicy: { const: 'music-only-v1' },
        },
      },
      RadioSchedule: {
        type: 'object', required: ['sessionId', 'items', 'totalDurationMs', 'schedulerPolicy'],
        properties: {
          sessionId: { type: 'string', format: 'uuid' }, totalDurationMs: { type: 'integer', minimum: 0 },
          schedulerPolicy: { const: 'music-only-v1' },
          items: {
            type: 'array', items: {
              type: 'object', required: ['id', 'position', 'segmentType', 'trackId', 'durationMs', 'codec', 'contentType', 'url'],
              properties: {
                id: { type: 'string', format: 'uuid' }, position: { type: 'integer', minimum: 0 },
                segmentType: { const: 'music' }, trackId: { type: 'string', format: 'uuid' },
                durationMs: { type: 'integer', minimum: 1 }, mix: { type: 'object' },
                expiresAt: { type: 'string', format: 'date-time' }, title: { type: 'string' }, artist: { type: 'string' },
                album: { type: ['string', 'null'] }, genre: { type: ['string', 'null'] },
                mood: { type: 'array', items: { type: 'string' } }, codec: { type: 'string', enum: ['opus', 'aac', 'original'] },
                contentType: { type: 'string' }, url: { type: 'string', format: 'uri' },
                urlExpiresInSeconds: { type: 'integer', maximum: 900 }, cacheControl: { const: 'private, no-store' },
              },
            },
          },
        },
      },
      RadioSkipRequest: {
        type: 'object', additionalProperties: false, required: ['segmentId'],
        properties: { segmentId: { type: 'string', format: 'uuid' } },
      },
      RadioFeedbackRequest: {
        type: 'object', additionalProperties: false, required: ['segmentId', 'reaction'],
        properties: {
          segmentId: { type: 'string', format: 'uuid' },
          reaction: { type: 'string', enum: ['like', 'dislike', 'skip', 'report'] },
        },
      },
      VoiceRenderRequest: {
        type: 'object', additionalProperties: false, required: ['scriptId', 'voice'],
        properties: { scriptId: { type: 'string', format: 'uuid' }, voice: { type: 'string', minLength: 1, maxLength: 100 } },
      },
      VoiceRenderResponse: {
        type: 'object', required: ['cacheKey', 'provider', 'voice', 'durationMs', 'costMicrounits', 'cacheHit', 'url', 'urlExpiresInSeconds', 'cacheControl'],
        properties: {
          cacheKey: { type: 'string', pattern: '^[a-f0-9]{64}$' }, provider: { type: 'string' }, voice: { type: 'string' },
          durationMs: { type: 'integer', minimum: 1 }, costMicrounits: { type: 'string' }, cacheHit: { type: 'boolean' },
          url: { type: 'string', format: 'uri' }, urlExpiresInSeconds: { type: 'integer', maximum: 900 },
          cacheControl: { const: 'private, no-store' },
        },
      },
      TrackMediaResponse: {
        type: 'object', required: ['trackId', 'codec', 'contentType', 'url', 'expiresInSeconds', 'cacheControl'],
        properties: {
          trackId: { type: 'string', format: 'uuid' }, codec: { type: 'string', enum: ['opus', 'aac', 'original'] },
          contentType: { type: 'string' }, url: { type: 'string', format: 'uri' },
          expiresInSeconds: { type: 'integer', minimum: 1, maximum: 900 }, cacheControl: { const: 'private, no-store' },
        },
      },
      TrackPatch: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 300 }, artistDisplay: { type: 'string', minLength: 1, maxLength: 300 },
          album: { type: ['string', 'null'], maxLength: 100 }, genre: { type: ['string', 'null'], maxLength: 100 },
          mood: { type: 'array', maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 50 } },
        },
      },
      UploadIntentRequest: {
        type: 'object', additionalProperties: false,
        required: ['title', 'artistDisplay', 'contentType', 'sizeBytes'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 300 },
          artistDisplay: { type: 'string', minLength: 1, maxLength: 300 },
          contentType: { type: 'string', enum: ['audio/aac', 'audio/flac', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/opus', 'audio/wav', 'audio/webm', 'audio/x-wav'] },
          sizeBytes: { type: 'integer', minimum: 1, maximum: 209715200 },
        },
      },
      UploadIntentResponse: {
        type: 'object', required: ['uploadId', 'trackId', 'status', 'expiresAt', 'upload'],
        properties: {
          uploadId: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          status: { const: 'pending' }, expiresAt: { type: 'string', format: 'date-time' },
          upload: {
            type: 'object', required: ['url', 'method', 'headers', 'expiresInSeconds'],
            properties: {
              url: { type: 'string', format: 'uri' }, method: { const: 'PUT' },
              headers: { type: 'object', additionalProperties: { type: 'string' } },
              expiresInSeconds: { type: 'integer', minimum: 1, maximum: 300 },
            },
          },
        },
      },
      UploadCompleteResponse: {
        type: 'object', required: ['uploadId', 'trackId', 'mediaObjectId', 'status'],
        properties: {
          uploadId: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          mediaObjectId: { type: 'string', format: 'uuid' }, status: { const: 'queued' },
        },
      },
      PublishRequest: {
        type: 'object', additionalProperties: false, required: ['rightsConfirmed', 'offerVersion'],
        properties: { rightsConfirmed: { const: true }, offerVersion: { type: 'string', minLength: 1, maxLength: 100 } },
      },
      ModerationDecision: {
        type: 'object', additionalProperties: false, required: ['decision', 'reason'],
        properties: {
          decision: { type: 'string', enum: ['approve', 'reject', 'escalate'] },
          reason: { type: 'string', minLength: 1, maxLength: 2000 },
        },
      },
      ModerationItem: {
        type: 'object', required: ['id', 'trackId', 'reason', 'status', 'createdAt', 'ownerId', 'title', 'artist'],
        properties: {
          id: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          reason: { type: 'string' }, autoScore: { type: ['number', 'null'] },
          status: { type: 'string', enum: ['pending', 'assigned', 'escalated'] },
          assigneeId: { type: ['string', 'null'], format: 'uuid' }, createdAt: { type: 'string', format: 'date-time' },
          ownerId: { type: 'string', format: 'uuid' }, title: { type: 'string' }, artist: { type: 'string' },
          genre: { type: ['string', 'null'] }, mood: { type: 'array', items: { type: 'string' } },
          durationMs: { type: ['integer', 'null'] }, rightsConfirmedAt: { type: ['string', 'null'], format: 'date-time' },
          rightsOfferVersion: { type: ['string', 'null'] },
        },
      },
      RightsClaimRequest: {
        type: 'object', additionalProperties: false,
        required: ['trackId', 'claimantEmail', 'claimantName', 'evidenceUrl', 'claimText'],
        properties: {
          trackId: { type: 'string', format: 'uuid' }, claimantEmail: { type: 'string', format: 'email', maxLength: 254 },
          claimantName: { type: 'string', minLength: 1, maxLength: 120 },
          evidenceUrl: { type: 'string', format: 'uri', pattern: '^https://', maxLength: 2048 },
          claimText: { type: 'string', minLength: 20, maxLength: 5000 },
        },
      },
      CounterNoticeRequest: {
        type: 'object', additionalProperties: false, required: ['counterNoticeText'],
        properties: { counterNoticeText: { type: 'string', minLength: 20, maxLength: 5000 } },
      },
      TrackSubmission: {
        type: 'object', required: ['id', 'status', 'visibility', 'moderation'],
        properties: {
          id: { type: 'string', format: 'uuid' }, status: { const: 'in_review' }, visibility: { const: 'private' },
          moderation: {
            type: 'object', required: ['id', 'status', 'createdAt'],
            properties: {
              id: { type: 'string', format: 'uuid' }, status: { const: 'pending' },
              createdAt: { type: 'string', format: 'date-time' },
            },
          },
        },
      },
      ModerationDecisionResponse: {
        type: 'object', required: ['id', 'trackId', 'status'],
        properties: {
          id: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          status: { type: 'string', enum: ['approved', 'rejected', 'escalated'] },
        },
      },
      RightsClaim: {
        type: 'object', required: ['id', 'trackId', 'status', 'createdAt', 'slaDueAt'],
        properties: {
          id: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          status: { const: 'open' }, createdAt: { type: 'string', format: 'date-time' },
          slaDueAt: { type: 'string', format: 'date-time' },
        },
      },
      CounterNoticeResponse: {
        type: 'object', required: ['id', 'trackId', 'status', 'counterNoticeAt'],
        properties: {
          id: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          status: { const: 'counter_notice' }, counterNoticeAt: { type: 'string', format: 'date-time' },
        },
      },
      RightsClaimsPage: {
        type: 'object', required: ['items'],
        properties: { items: { type: 'array', items: { $ref: '#/components/schemas/AdminRightsClaim' } } },
      },
      AdminRightsClaim: {
        type: 'object', required: [
          'id', 'trackId', 'claimantEmail', 'claimantName', 'evidenceUrl', 'claimText', 'status',
          'createdAt', 'resolvedAt', 'slaDueAt', 'counterNoticeText', 'counterNoticeAt', 'counterNoticeBy',
          'title', 'artist', 'trackStatus',
        ],
        properties: {
          id: { type: 'string', format: 'uuid' }, trackId: { type: 'string', format: 'uuid' },
          claimantEmail: { type: ['string', 'null'], format: 'email' }, claimantName: { type: ['string', 'null'] },
          evidenceUrl: { type: ['string', 'null'], format: 'uri' }, claimText: { type: 'string' },
          status: { type: 'string', enum: ['open', 'accepted', 'rejected', 'counter_notice'] },
          createdAt: { type: 'string', format: 'date-time' },
          resolvedAt: { type: ['string', 'null'], format: 'date-time' }, slaDueAt: { type: 'string', format: 'date-time' },
          counterNoticeText: { type: ['string', 'null'] }, counterNoticeAt: { type: ['string', 'null'], format: 'date-time' },
          counterNoticeBy: { type: ['string', 'null'], format: 'uuid' }, title: { type: 'string' }, artist: { type: 'string' },
          trackStatus: { type: 'string', enum: ['quarantine', 'in_review', 'published', 'rejected', 'taken_down'] },
        },
      },
      Error: {
        type: 'object', required: ['error'], properties: {
          error: {
            type: 'object', required: ['code', 'message', 'request_id'],
            properties: { code: { type: 'string' }, message: { type: 'string' }, request_id: { type: 'string', format: 'uuid' } },
          },
        },
      },
    },
  },
};

// Every v2 operation except health and schema discovery is rate-limited. Keep
// standard throttle/storage-failure responses visible in the published contract.
function rateLimitErrorResponse(description, { retryAfter = false } = {}) {
  return {
    description,
    ...(retryAfter ? {
      headers: {
        'Retry-After': { description: 'Seconds until this rate-limit window resets.', schema: { type: 'integer', minimum: 1 } },
        'RateLimit-Limit': { description: 'Maximum requests in the current window.', schema: { type: 'integer', minimum: 1 } },
        'RateLimit-Remaining': { description: 'Requests remaining in the current window.', schema: { type: 'integer', minimum: 0 } },
        'RateLimit-Reset': { description: 'Seconds until this rate-limit window resets.', schema: { type: 'integer', minimum: 0 } },
      },
    } : {}),
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  };
}

for (const [path, pathItem] of Object.entries(PLATFORM_OPENAPI.paths)) {
  if (path === '/api/v2/health' || path === '/api/v2/openapi.json') continue;
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const operation = pathItem[method];
    if (!operation) continue;
    operation.responses ??= {};
    operation.responses[429] ??= rateLimitErrorResponse('Too many requests; retry after the indicated delay.', { retryAfter: true });
    operation.responses[503] ??= rateLimitErrorResponse('Rate-limit protection is temporarily unavailable.');
  }
}
