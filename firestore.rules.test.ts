/**
 * Security Rules Verification Spec for MP3Flow
 * Documents the 12 adversarial ("Dirty Dozen") assertions enforced by firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read',
    operation: 'get',
    path: '/users/alice/conversions/conv_001',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-User Profile Read',
    operation: 'get',
    path: '/users/alice',
    auth: { uid: 'bob', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-User History List',
    operation: 'list',
    path: '/users/alice/conversions',
    auth: { uid: 'bob', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity Spoofing on Create',
    operation: 'create',
    path: '/users/bob/conversions/conv_002',
    auth: { uid: 'bob', email_verified: true },
    payload: { userId: 'alice', videoId: 'jNQXAC9IVRw', bitrate: 320 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified Email Write',
    operation: 'create',
    path: '/users/alice',
    auth: { uid: 'alice', email_verified: false },
    payload: {
      uid: 'alice',
      displayName: 'Alice',
      defaultBitrate: 320,
      defaultSampleRate: 44100,
      normalizeAudio: false,
      maxConcurrency: 2,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow Field Injection',
    operation: 'create',
    path: '/users/alice',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      uid: 'alice',
      displayName: 'Alice',
      defaultBitrate: 320,
      defaultSampleRate: 44100,
      normalizeAudio: false,
      maxConcurrency: 2,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Invalid Bitrate Enum',
    operation: 'create',
    path: '/users/alice/conversions/conv_003',
    auth: { uid: 'alice', email_verified: true },
    payload: { userId: 'alice', videoId: 'jNQXAC9IVRw', bitrate: 999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Oversized Title Resource Poisoning',
    operation: 'create',
    path: '/users/alice/conversions/conv_004',
    auth: { uid: 'alice', email_verified: true },
    payload: { userId: 'alice', videoId: 'jNQXAC9IVRw', title: 'A'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID Poisoning',
    operation: 'create',
    path: '/users/alice/conversions/invalid$id!@#',
    auth: { uid: 'alice', email_verified: true },
    payload: { userId: 'alice', videoId: 'jNQXAC9IVRw', bitrate: 320 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Forged Timestamp on Create',
    operation: 'create',
    path: '/users/alice/conversions/conv_005',
    auth: { uid: 'alice', email_verified: true },
    payload: { userId: 'alice', createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Immutable Field Tampering',
    operation: 'update',
    path: '/users/alice/conversions/conv_001',
    auth: { uid: 'alice', email_verified: true },
    payload: { videoId: 'tampered_id' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Terminal State Violation on Archived Conversion',
    operation: 'update',
    path: '/users/alice/conversions/conv_archived',
    auth: { uid: 'alice', email_verified: true },
    payload: { title: 'Mutated After Archive' },
    expected: 'PERMISSION_DENIED',
  },
];
