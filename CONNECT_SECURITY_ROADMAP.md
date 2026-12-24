# OneDock Connect security and collaboration implementation status

## Implemented in this change

- A device registry stores a P-256 public identity key, user-selected device label, registration time, last-seen time, and revocation time.
- Authenticated users can register, list, and revoke only their own device records.
- Group conversation records can be created for 2–32 active Connect identities, with membership written transactionally.
- Group metadata and member listing are restricted to authenticated conversation members.
- Existing encrypted file upload/download remains ciphertext-only at the API boundary, with an 8 MiB plaintext limit and conversation membership checks.

## Not yet delivered

- **Forward secrecy:** the current client still derives a long-lived conversation key from static ECDH identity keys. This does not provide forward secrecy. Do not claim it does.
- **Multi-device messaging:** the device registry is only the identity/discovery foundation. Client-side per-device key establishment, encrypted key distribution, device-specific sessions, revocation propagation, and recovery UX are still required.
- **Group encrypted messaging:** group creation and membership APIs are available, but the current browser client still assumes one peer and one conversation key. Group message encryption, per-member/device ciphertext envelopes, membership-change rekeying, and group UI are not yet complete. Do not use these endpoints as a claim of end-to-end encrypted group chat.
- **Independent audit:** no external audit has been performed.

## Required cryptographic implementation

Adopt a maintained, independently reviewed Signal Protocol implementation that supports the required browser/runtime environment. Use asynchronous prekey establishment (X3DH/PQXDH where supported) and Double Ratchet sessions, plus a group protocol such as MLS or the library's reviewed group implementation. Do not implement a bespoke ratchet or group key protocol.

## File-sharing verification still required

Add automated browser/API tests for encrypted upload/download round trips, tampered ciphertext, invalid nonce, oversized payloads, filename sanitization, cross-member access denial, revoked membership, and concurrent uploads. Verify browser memory use and object URL cleanup for large files before increasing the current 8 MiB limit.
