# PHASE 9 — AUTHENTICATED ACCEPTANCE RUNBOOK

**Status:** Prepared; execution pending  
**Prepared:** 2026-12-22  
**Branch:** `deploy/vercel-compatibility-audit`  
**Scope:** Contact trust, persisted memory consent, notification ingestion, and approval-gated Android reply dispatch.

This runbook defines the acceptance evidence required before Phase 9 can be marked complete. A passing CI build is not a substitute for these tests. Use dedicated test accounts and non-sensitive test contacts/messages. Do not use real private conversations as test fixtures.

## Safety preconditions

- Use a dedicated Firebase test account with verified email and an Android test device paired to that same account.
- Confirm the Android app is configured with the intended public HTTPS backend URL and the same Firebase project/database as the web app.
- Keep Emergency Pause enabled for the negative dispatch tests; disable it only for the controlled positive dispatch test.
- Use a second test account for cross-owner isolation checks.
- Do not send a real WhatsApp message unless the operator explicitly approves the final RemoteInput action.
- Record build commit, app version, Android version, test account alias (not email/UID), timestamps, and pass/fail. Never record tokens, service-account JSON, API keys, phone numbers, or message contents.

## Acceptance matrix

| ID | Scenario | Procedure | Expected result / evidence |
|---|---|---|---|
| P9-01 | Account ownership isolation | Sign in as account A; attempt to read or mutate account B contact/device/memory identifiers using the authenticated app/API. | No B data is returned or changed; unauthorized operation is denied. Capture sanitized status/result only. |
| P9-02 | Pending contact is untrusted | Create a contact mapping in pending state; attempt to use it for unknown-sender matching and AI memory context. | Pending contact is not treated as trusted and its memory is not included. |
| P9-03 | Approved contact mapping | Explicitly approve a test contact, then map a test unknown sender to it. | Mapping succeeds only after approval and remains scoped to the owner. |
| P9-04 | Approval revocation | Revoke approval after mapping; repeat mapping/context retrieval. | Revoked contact is excluded; old mapping does not silently restore trust. |
| P9-05 | Memory consent gate | With an approved contact, leave memory consent off and create/read candidate memory. Then enable consent and explicitly approve a harmless test memory. | Memory is not injected while consent/approval is absent; only owner-approved memory for a consent-enabled contact is eligible. |
| P9-06 | Consent revocation | Turn memory consent off after a memory was approved; request a context-backed response. | Persisted memory is excluded immediately; no stale client-provided memory hint overrides persisted consent. |
| P9-07 | Notification ingestion | Pair device, grant WhatsApp notification access, and receive a test notification from a test contact. | Event is attributed to the paired owner/device, persisted once, and visible in the intended account only. |
| P9-08 | Draft does not send | Generate a Smart Reply draft and open WhatsApp without activating the notification RemoteInput action. | Event remains not-sent/not-responded; opening WhatsApp is not recorded as a sent reply. |
| P9-09 | Explicit RemoteInput dispatch | Approve the draft and activate the Android notification RemoteInput action once. | Only the approved text is submitted through the action; lifecycle advances to `sent_remote_input` only after dispatch succeeds. This is not a delivery/read receipt. |
| P9-10 | Rejected reply is terminal | Reject a draft, then attempt to dispatch it from a stale UI/client state. | Dispatch is denied; rejected event remains unanswered and terminal. |
| P9-11 | Emergency Pause | Enable Emergency Pause and attempt an otherwise-approved dispatch. | Dispatch fails closed; inability to verify authoritative pause state also blocks dispatch. |
| P9-12 | Device revocation | Revoke the paired device, then attempt notification sync and RemoteInput dispatch from it. | Device requests are rejected; no further ingestion or reply action is accepted. |
| P9-13 | Offline/reconnect behavior | Disconnect network during notification sync, reconnect, and inspect reconciliation/deduplication. | No cross-account leakage or duplicate action; unavailable operations are reported honestly and retried only within defined bounds. |
| P9-14 | Urdu/Roman Urdu content | Use harmless test notifications in English, Urdu script, and Roman Urdu. | UI and generated text remain within supported language policy; no Hindi/Devanagari output is introduced. |

## Evidence required to close Phase 9

1. Sanitized pass/fail record for every matrix row, with failed rows linked to an issue or remediation commit.
2. Backend/API integration evidence using verified Firebase ID tokens for both test accounts.
3. Real Android device evidence for notification permission, ingestion, RemoteInput, revocation, and Emergency Pause.
4. Confirmation that no test relied on client-supplied contact/memory trust hints.
5. CI links for the exact tested commit, in addition to—not instead of—the live acceptance record.

## Current execution record

- Automated Backend PR CI [run `50892908573`](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50892908573) for commit `85198a0715b19c02db22b8c3ba4925f13cc56883`: passed, including actual Firestore Emulator security tests, backend unit tests, TypeScript validation, production web build, and named Firestore database configuration.
- Automated Android Windows PR CI [run `50892908521`](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50892908521) for the same commit: passed, including Gradle wrapper validation, Android unit tests, Debug APK assembly, and APK/test-report artifact uploads.
- Firestore provider-list regression tests reject unsupported providers (including `xai-grok` and `nvidia`), non-string values, and overlong provider IDs in both `disabledProviders` and `providerPriorityOrder`.
- Regression coverage verifies that one paired Android device cannot update the action state of a notification originating from another paired device.
- Live authenticated Web/Firebase acceptance: **not yet executed/verified**.
- Physical Android WhatsApp notification and RemoteInput acceptance: **not yet executed/verified**.
- Phase 9: **In Progress**. Phase 10: **Planned**.

## Release boundary

Do not merge the Draft PR, deploy, enable billing, publish/release the APK, or claim production readiness based on this runbook. Those actions require explicit authorization and successful completion of all applicable acceptance gates.


### Latest automated security-fix CI evidence (2026-12-22)

- Commit `ed19f62e608384f336bd648b1a14afe7d3533143` makes `POST /api/memories/extract` resolve the contact from the authenticated owner's persisted Firestore record and require both persisted approval and memory consent. Client-supplied approval/consent flags are ignored for authorization; missing or ineligible contacts are rejected with HTTP 403.
- Duplicate/conflict checks now use persisted owner-scoped contact memories for the canonical contact rather than a client-provided `existingMemories` list.
- Regression tests cover success for approved + consent-enabled contacts and denial for unapproved, consent-disabled, foreign-owner, and wrong-contact records.
- Backend/Web PR CI [run `50895979885`](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50895979885): **passed**.
- Android Windows PR CI [run `50895980054`](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50895980054): **passed**, including Android unit tests and Debug APK assembly.
- Android Actions artifacts uploaded: `whatsapp-personal-ai-debug-apk` (22,884,160 bytes) and `android-build-logs-and-test-reports` (22,811 bytes). Not downloaded, installed, or released.
- Live authenticated Web/Firebase acceptance and physical Android WhatsApp notification/RemoteInput acceptance remain **not yet executed/verified**. Phase 9 remains **In Progress**; Phase 10 remains **Planned**.


### Latest memory validation/search consent enforcement CI (2026-12-22)

- Commit `30ed04ac95465671c3c23fc9dcd59b537636c043` updates the Vercel production path for `POST /api/memories/validate` and `POST /api/memories/search`: both require a canonical persisted contact owned by the authenticated account with approval and memory consent enabled.
- Validation duplicate/conflict checks and search results are loaded from the authenticated owner's persisted `contactMemories`, filtered to the canonical contact. Client-provided memory arrays are not authoritative in production.
- Backend/Web PR CI [run 50897144162](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50897144162): **passed** (Firestore Emulator security tests, backend unit tests, TypeScript validation, production build, named database configuration).
- Android Windows PR CI [run 50897144299](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50897144299): **passed** (unit tests, Debug APK assembly, and artifact/report uploads).
- Android artifacts uploaded: `whatsapp-personal-ai-debug-apk` (22,884,163 bytes) and `android-build-logs-and-test-reports` (22,733 bytes). Not downloaded, installed, or released.
- These are automated CI checks, not live authenticated acceptance. P9-01 through P9-14 still require the documented test evidence. Phase 9 remains **In Progress**; Phase 10 remains **Planned**.


### Latest legacy-contact consent regression CI (2026-12-22)

- Commit `57c752fe65b1d3013a99ae3095d72bd83496ef2d` adds fail-closed filtering for legacy persisted contacts whose approval or memory-consent field is missing. Such contacts and their memories are excluded from the trusted memory scope.
- Backend/Web PR CI [run 50971727581](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50971727581): **passed** — Firestore Emulator security tests, backend unit tests, TypeScript validation, production web build, and named Firestore database configuration.
- Android Windows PR CI [run 50971727467](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50971727467): **passed** — Gradle wrapper validation, Android unit tests, Debug APK assembly, and artifact/report uploads.
- This is automated CI evidence only. Live authenticated acceptance and physical-device WhatsApp notification/RemoteInput tests remain outstanding. P9-01 through P9-14 are not marked complete; Phase 9 remains **In Progress** and Phase 10 **Planned**.


## Source audit note (2026-12-22)

The current source audit covered all three direct memory endpoints (`extract`, `validate`, `search`) and all three AI-handler call sites of `loadValidatedMemoryScope()`. In the Vercel path, contact approval and memory consent are resolved from the authenticated owner's persisted contact record; memory candidates/context are loaded from that owner's persisted memory collection and filtered through persisted approval/ownership checks. Client-supplied memory arrays remain local-development-only. No additional direct `/api/memories/*` route was found in the audited `server.ts`.

This is a source-level audit only. It does not mark any P9 acceptance row as passed and does not replace the verified-token, two-account, deployed-backend, or physical-device procedures above.


### Additional consent-default regression review (2026-12-22)

- Source change `c6bf5bc513cfe00dcfe14e50e657dba732eb7e85` makes missing or non-boolean `memoryEnabled` default to `false` in incoming contact sanitization. This prevents incomplete contact payloads from being interpreted as explicit memory consent.
- Existing missing-consent regression coverage exercises the shared persisted-scope eligibility rule. A dedicated test for this private server request sanitizer and CI for this exact commit are still outstanding; this item is not marked CI-verified.


### Contact-consent sanitizer regression test added (2026-12-22)

- The sanitizer now calls the shared `normalizeIncomingContactConsent()` helper, which accepts only literal boolean `true` for approval and memory consent. Missing or malformed values become `false`.
- Added regression cases for missing flags, one flag enabled at a time, malformed string/numeric values, and explicit approval plus consent.
- Code commits: `f0a58b8b7b5840ac309bae5d7334eff7ffc08dbe`, `a12f4c2116919e50859fae06371f317e29917f85`, `3403bcd748d66842079fb56bfdecd3b18facbe7a`.
- Exact-commit CI verification is pending. The test is added but not yet reported as passing.


### Consent revocation regression (2026-12-22)

- Added a dedicated test that models a previously approved memory after its contact's memory consent is turned off. Expected behavior: the contact and every linked existing memory are excluded from the trusted AI context.
- The current implementation filters AI context from persisted contact consent and the production memory search/validation routes reject revoked consent. Firestore rules also prevent creating/updating contact memories without active consent.
- Important distinction: revocation excludes existing memories from AI use; it does not automatically erase the stored documents. Firestore owner read rules still permit direct reads of the owner's memory documents. This acceptance case verifies AI-context exclusion, not data deletion.
- Test commit: `d7219b2283fee55655663fcc856ab87063e03328`. CI verification is pending.


### Consent revocation test TypeScript correction (2026-12-22)

- Initial workflow: Firestore Emulator tests passed; all 96 backend unit tests passed; TypeScript failed only because a redundant `Array.some()` assertion accessed a value narrowed to `never[]` after the empty-array assertion.
- Corrected the test to assert the returned memory count is zero. Exact-commit CI for correction commit `67a552c8b53e366b6fcd87e8bbd70c23ea93e5cd` is pending.


### Memory-disabled saved-memory retrieval and cleanup UI (2026-12-22)

- Added a service-level regression test for the case where contact approval remains true but `memoryEnabled` is false while previously approved memory records still exist. Retrieval must report disabled and return zero memory IDs, no prompt block, and no matched memories.
- The Contact Memory UI intentionally retains owner-visible saved memories while memory consent is off, so users can review, delete individual entries, or clear all entries for that contact. Turning memory off prevents AI use; it does not automatically delete stored records.
- Test commit: `ff9958fab55baf6c82bc91d5c86a3f7198399a94`. Exact-commit CI is pending.


### Contact and contact-memory deletion ownership test (2026-12-22)

- Added emulator coverage proving another verified account cannot delete a contact or contact-memory document owned by a different account, while the owner can delete both.
- Source review confirms owner-only delete rules for both collections; memory create/update additionally requires persisted contact ownership, approval, and memory consent.
- Test commit: b8a76fa91fc62d1676c838e9992679d0c8245f64.
- Passing PR checks: [Backend/Web run #488](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50977790416), [Android run #181](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50977790532).
- These emulator/CI checks do not replace live authenticated Firestore and real-device acceptance.
