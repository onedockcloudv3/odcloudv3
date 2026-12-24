# OneDock Connect security review and independent audit scope

**Status:** audit not yet performed. This document is a scope and evidence checklist, not an audit report, certification, or claim that the implementation is secure.

## Current security controls

- Browser-side ECDH P-256 and AES-256-GCM encryption for message and file content.
- Private identity keys are stored in browser IndexedDB; the server stores public JWKs.
- Same-origin checks and authenticated sessions protect Connect API mutations.
- Conversation membership is checked before messages, files, and call signalling are accessed.
- Identity safety codes are SHA-256 fingerprints truncated to 160 bits and formatted for manual comparison.
- A contact is marked verified only after the user confirms an exact match through a separate trusted channel. Verification is local to the browser and is invalidated when the observed public key changes.

## Known limitations — do not market as independently verified

1. The current static ECDH conversation key has **no forward secrecy**. Compromise of a long-term identity private key may expose recorded historical ciphertext.
2. Identity verification is manual, out-of-band and local to one browser. There is no key transparency log, signed key-change history, multi-device trust model, or server-independent identity attestation.
3. Voice/video media security depends on browser WebRTC behaviour and signalling integrity. TURN credentials, relay configuration, and call security require separate validation.
4. Browser compromise, malicious extensions, endpoint malware, insecure backups, and loss of local keys remain material risks.
5. No independent penetration test, cryptographic protocol review, or third-party audit has been completed.

## Required forward-secrecy work

Do not describe a per-message nonce, periodic key rotation, or the current ECDH setup as forward secrecy. Before enabling a forward-secrecy claim, replace the static shared-secret design with a reviewed protocol implementation (preferably a maintained Signal Protocol implementation providing X3DH/PQXDH and Double Ratchet, subject to current library and platform support). Required properties include authenticated prekeys, one-time prekey lifecycle and replay protection, per-message ratchet state, skipped-message limits, safe state persistence, identity-change handling, multi-device semantics, and recovery behaviour. Do not write a bespoke ratchet for production.

## Independent audit scope

Commission an independent security firm with demonstrable applied cryptography and WebRTC expertise. The engagement should include:

- Threat modelling and protocol review of identity keys, safety-code verification, session establishment, message/file encryption, and key lifecycle.
- Review of browser storage, XSS/CSP exposure, supply-chain dependencies, session/authentication, authorization, rate limits, and abuse controls.
- API and database penetration testing, including membership isolation, IDOR, replay, malformed payloads, signalling abuse, and resource exhaustion.
- WebRTC review covering DTLS-SRTP, ICE/TURN configuration, credential expiry, relay exposure, and signalling authentication.
- Forward-secrecy and post-compromise-security validation after the ratchet implementation is complete.
- A written report with severity-ranked findings, reproducible evidence, remediation guidance, retest results, and an explicit statement of tested commit/version and exclusions.

## Release gate

Do not claim “independently audited”, “forward-secret”, “post-compromise secure”, or equivalent until the relevant independent review is complete, critical/high findings are fixed, and the auditor has retested the fixes. Publish the audit date, scope, tested version, exclusions, and remediation status without exposing exploitable details.
