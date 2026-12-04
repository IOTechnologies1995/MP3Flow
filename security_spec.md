# MP3Flow Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: A `UserProfile` document at `/users/{userId}` can only be read, created, or updated by the authenticated user whose `request.auth.uid == userId`. Listing `/users` is universally denied.
2. **Parent Existence (Master Gate)**: A `ConversionRecord` document under `/users/{userId}/conversions/{conversionId}` cannot be created or deleted unless the parent `/users/{userId}` profile document exists and belongs to `request.auth.uid`.
3. **Verified Identity**: All write operations (`create`, `update`, `delete`) require `request.auth != null && request.auth.token.email_verified == true`.
4. **Schema Strictness & Anti-Shadow-Fields**: Every create must match exact required and allowed keys (`hasAll` + `hasOnly`). Every update must pass `isValidUserProfile` or `isValidConversionRecord` and restrict modified keys via `affectedKeys().hasOnly(...)`.
5. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on create and never change on update. `updatedAt` must equal `request.time` on every create and update. `uid`, `userId`, and `videoId` are immutable after creation.
6. **Terminal State Locking**: Once a `ConversionRecord` transitions to `status == 'archived'`, no further updates are permitted.
7. **Secure List Queries**: `allow list` on `/users/{userId}/conversions/{conversionId}` validates both `isOwner(userId)` and `resource.data.userId == request.auth.uid` without any `get()` or `exists()` calls.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read**: Read `/users/alice/conversions/c1` with `auth == null` -> `PERMISSION_DENIED`.
2. **Cross-User Profile Read**: `bob` reads `/users/alice` -> `PERMISSION_DENIED`.
3. **Cross-User History List**: `bob` lists `/users/alice/conversions` -> `PERMISSION_DENIED`.
4. **Identity Spoofing on Create**: `bob` creates `/users/bob/conversions/c1` with `userId: "alice"` -> `PERMISSION_DENIED`.
5. **Unverified Email Write**: Authenticated user with `email_verified: false` creates `/users/alice` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: `alice` creates `/users/alice` with extra ghost field `isAdmin: true` -> `PERMISSION_DENIED`.
7. **Invalid Bitrate Enum**: `alice` creates conversion with `bitrate: 999` -> `PERMISSION_DENIED`.
8. **Resource Poisoning via Oversized Title**: `alice` creates conversion with 5,000-character `title` -> `PERMISSION_DENIED`.
9. **Path ID Poisoning**: `alice` creates conversion at `/users/alice/conversions/bad$id!@#` -> `PERMISSION_DENIED`.
10. **Forged Timestamp**: `alice` creates conversion with client-forged `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
11. **Immutable Field Tampering**: `alice` updates `videoId` or `createdAt` on an existing conversion -> `PERMISSION_DENIED`.
12. **Terminal State Violation**: `alice` updates `title` on a conversion whose existing `status` is `'archived'` -> `PERMISSION_DENIED`.
