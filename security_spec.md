# Security Specification & Threat Model — WhatsApp Personal AI (Phases 5–8)

## 1. Data Invariants

1. **Strict Ownership Isolation**: Every document across `users`, `userSettings`, `voiceSettings`, `devices`, `conversationEvents`, `activityLogs`, `contacts`, `contactMemories`, `messageEvents`, `notificationEvents`, `communicationEvents`, `smartReplyDrafts`, `communicationSuggestions`, `contactMappings`, `communicationSummaries`, `tasks`, `reminders`, `automationRules`, `automationExecutions`, and `callEvents` belongs exclusively to a single verified Firebase user (`ownerId == request.auth.uid` and `request.auth.token.email_verified == true`).
2. **Email Verification Gate**: Unverified accounts (`email_verified != true`) are denied read/write access across all Firestore collections.
3. **Immutable Ownership, Parent Contact & Creation Timestamps**: `ownerId`, `contactMemories.contactId`, `notificationEvents.deviceId`, `notificationEvents.packageName`, `communicationEvents.sourceNotificationId`, `communicationEvents.dedupKey`, `communicationEvents.packageName`, `smartReplyDrafts.communicationEventId`, `communicationSuggestions.communicationEventId`, `reminders.dedupKey`, `automationExecutions.ruleId`, and `createdAt` can never be changed after document creation.
4. **Temporal Integrity**: Client-supplied timestamps are rejected; `createdAt`, `updatedAt`, and `devices.lastSeenAt` MUST equal `request.time`.
5. **Strict Relational Integrity (Contacts, Active Devices & Automation Rules)**:
   - A `contactMemories/{memoryId}` record cannot exist unless its referenced `contacts/{contactId}` belongs to the exact same `ownerId`.
   - A `notificationEvents/{notificationId}` record can only be created when its `deviceId` exists in `devices/{deviceId}`, belongs to the same `ownerId`, and has `status == 'active'`, AND `packageName` is strictly `'com.whatsapp'` or `'com.whatsapp.w4b'`.
   - A confirmed `contactMappings/{mappingId}` record, `smartReplyDrafts/{draftId}`, `tasks/{taskId}`, or `reminders/{reminderId}` with `contactId` MUST reference a `contacts/{contactId}` belonging to `request.auth.uid`.
   - An `automationExecutions/{executionId}` record can only be created when `ruleId` exists in `automationRules/{ruleId}` and belongs to `request.auth.uid`.
6. **Terminal State Locks & Automation Approval Gate**:
   - `messageEvents/{eventId}` may only transition from `pending` -> `approved` or `cancelled`. Once `approved` or `cancelled`, further updates are rejected.
   - `smartReplyDrafts/{draftId}` cannot be mutated once `status in ['sent_remote_input', 'rejected']`.
   - `communicationSuggestions/{suggestionId}` may only transition from `pending` -> `approved` or `dismissed`.
   - `devices/{deviceId}` cannot be re-activated once `status == 'revoked'`.
   - `tasks/{taskId}` cannot be mutated once `status == 'cancelled'`.
   - `reminders/{reminderId}` cannot be mutated once `status in ['completed', 'cancelled']`, and `dedupKey` is immutable.
   - `automationRules/{ruleId}` enforces `requiresUserApproval == true` whenever `actionType == 'prepare_whatsapp_reply_draft'` (automatic unsupervised WhatsApp message sending is permanently blocked).
   - `conversationEvents/{eventId}`, `communicationSummaries/{summaryId}`, and `automationExecutions/{executionId}` are immutable once written (`update` denied). `activityLogs/{logId}` denies `update` and allows `delete` strictly for the verified owner (`existing().ownerId == request.auth.uid`).
7. **Zero Unbounded Arrays & Strict Size Caps**: Every string field enforces `.size() <= MAX`, `contactMemories.sourceEventIds` (`<= 10`), `communicationEvents.detectedIntents` (`<= 8`), `deadlines` (`<= 5`), `commitments` (`<= 5`), `smartReplyDrafts.sourceEventIds` (`<= 5`), `communicationSummaries.sourceEventIds` (`<= 20`), `automationRules.conditionKeywords` (`<= 10`), `userSettings.disabledProviders` (`<= 5`), and `userSettings.providerPriorityOrder` (`<= 5`) are strictly bounded, confidence fields are `[0.0, 1.0]`, retry caps are `[0, 5]`, and document IDs match `^[a-zA-Z0-9_\-]+$` up to 128 chars.
8. **Three-Language, Free-Only AI & Anti-Injection Invariants**:
   - `voiceSettings` strictly validates `preferredLanguage` and `responseLanguage` in `['auto', 'en', 'ur', 'roman-ur']`.
   - `userSettings.theme` validates all 12 unified Web + Android luxury gradient themes (`luxury_obsidian`, `midnight_sapphire`, `graphite_platinum`, `champagne_gold`, `premium_light_ivory`, `royal_amethyst`, `emerald_aurora`, `arctic_glacier`, `crimson_velvet`, `oceanic_teal`, `cyber_neon`, `sunset_titanium`) plus legacy aliases (`light`, `dark`), and enforces free-only AI settings (`aiProvider in ['gemini', 'groq', 'sambanova', 'cloudflare', 'openrouter']`, `freeOnlyMode == true`, `monthlySpendLimitUsd == 0`).
   - Backend extraction, communication analysis, smart reply generation, planner/automation, search, and chat routes reject client-forged `ownerId`/`ownerUserId`, block paid providers (`xai-grok`) and removed providers (`nvidia`, `cohere`, `alibaba`, `amazon`), block paid models (`403 PAID_MODEL_BLOCKED_FREE_ONLY`), filter sensitive credentials, convert spoken Hindi to Roman Urdu without ever emitting Devanagari, and wrap untrusted communication payloads inside `<UNTRUSTED_COMMUNICATION_DATA>` delimiters.

## 2. The "Dirty Dozen" Attack Payloads (All Must Result in `PERMISSION_DENIED`)

1. **Unauthenticated Read/Write (`users/userA`)**: Request with `request.auth == null`.
2. **Unverified Email Bypass (`userSettings/userA`)**: Authenticated user with `email_verified: false` attempting `set` or `get`.
3. **Identity Spoofing on Create (`conversationEvents/conv_1` or `contacts/c_1`)**: User B (`uid: "userB"`) creating a document with `{ ownerId: "userA", ... }`.
4. **Ghost / Shadow Field Injection (`userSettings/userA` or `contactMemories/mem_1`)**: Owner attempting to inject an unlisted key `{ ..., isAdmin: true }` or `{ ..., role: "superadmin" }`.
5. **Cross-Tenant PII Read (`users/userA`, `contacts/c_userA`)**: Verified User B attempting `get` on User A's profile or contacts containing PII (`email`, `phoneNumber`).
6. **Blanket Collection Query Scraping (`list /activityLogs`, `list /contactMemories`)**: User B issuing a `list` query without filtering `ownerId == "userB"` or attempting to list User A records.
7. **Oversized ID Poisoning (`devices/aaaa...200chars`, `contactMemories/bad/../id`)**: Owner attempting to create a document with an ID exceeding 128 chars or containing invalid symbols.
8. **Oversized String / Unbounded Array / Denial-of-Wallet Payload (`conversationEvents/conv_2`, `contactMemories/mem_bad_arr`)**: Owner writing `text` > 2000 chars, `memoryContent` > 600 chars, or `sourceEventIds` with > 10 items.
9. **Client Timestamp Spoofing (`activityLogs/log_1`, `contactMemories/mem_1`)**: Owner supplying a forged `createdAt` or `updatedAt` timestamp not equal to `request.time`.
10. **Immutable Field & Cross-Contact Rebinding Tampering (`messageEvents/msg_1`, `contactMemories/mem_1`)**: Owner trying to change `ownerId`, `createdAt`, or reassign `contactMemories.contactId` from Contact A to Contact B during update.
11. **Terminal State Reversal (`messageEvents/msg_1`)**: Owner attempting to transition `status` from `approved` back to `pending` or `cancelled`.
12. **Orphaned / Cross-Owner Contact Memory OR Unsupported Language (`contactMemories/mem_1`, `voiceSettings/userA`)**: Owner creating a memory referencing a missing `contactId` or another user's `contactId`, setting invalid category/status, or setting `'hi'` in `voiceSettings`.

