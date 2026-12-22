# Vercel + Firebase Production Readiness

This guide describes the current serverless deployment contract. It does not deploy the application or enable billing.

## Vercel project settings

- Import the existing `shams5khattak/WhatsApp-Personal-AI` repository.
- Select the `deploy/vercel-compatibility-audit` branch only for a preview deployment while this migration remains under review.
- Keep the project root at the repository root.
- Build command: `npm run build`.
- Output directory: `dist`.
- Keep the root `server.ts` Express entrypoint. Do not add a second catch-all API adapter unless a deployment test proves it is needed.
- `vercel.json` explicitly includes `firebase-applet-config.json` in the `server.ts` function bundle because the Firebase Admin module reads that file at runtime.

## Required Firebase configuration

The repository's `firebase-applet-config.json` contains public project metadata only:
- Firebase project ID
- Named Firestore database ID

The server also needs a private Firebase Admin credential in the Vercel project's Environment Variables:

- Name: `FIREBASE_SERVICE_ACCOUNT_JSON`
- Value: the complete JSON content of a service account belonging to the same Firebase project.

The server validates that the credential's `project_id` matches the project's configured Firebase project ID. It reads `client_email` and `private_key` from this JSON. Escaped newline sequences in the private key are normalized by the server.

### Secret-handling rules

- Add the variable in Vercel's project settings for the intended environment (Preview or Production).
- Never paste the service-account JSON into source files, GitHub commits, issue comments, chat messages, or build logs.
- Never add it to `firebase-applet-config.json`; that file is not a secrets file.
- Do not grant broader IAM permissions than required for Firebase Authentication token verification and the named Firestore database operations.
- If the service-account key is rotated, update the Vercel variable and redeploy the relevant environment.

The application can verify Firebase ID tokens without a service-account private key in some local configurations, but Firestore Admin reads/writes require server credentials. For Vercel, configure `FIREBASE_SERVICE_ACCOUNT_JSON` before treating authenticated persistence as production-ready.

## Pre-deployment verification checklist

- [ ] Confirm the Vercel project is linked to the intended repository and branch.
- [ ] Confirm build command and output directory match the settings above.
- [ ] Confirm `firebase-applet-config.json` is included in the deployed serverless function bundle.
- [ ] Add `FIREBASE_SERVICE_ACCOUNT_JSON` securely to the correct Vercel environment.
- [ ] Confirm the service account belongs to the same Firebase project ID.
- [ ] Confirm it can access the configured named Firestore database.
- [ ] Confirm Firebase Authentication ID-token verification works using a real signed-in test account.
- [ ] Confirm owner-isolated reads/writes for tasks, reminders, automation rules, communication records, device records, notifications, and AI quota state.
- [ ] Confirm storage failures return controlled errors and do not report false success.
- [ ] Confirm the frontend is served by Vercel's static output and the Express function handles API routes.
- [ ] Confirm logs contain no credentials, ID tokens, message contents, or private user data.

## Still not production-complete

- Vercel does not provide a guaranteed background scheduler in this configuration. Android Companion now supplies a best-effort periodic trigger for scheduled automations; server-side due checks and durable leases remain authoritative. Exact-time execution and always-on cloud execution are not guaranteed.
- Android Companion must be configured with the verified public HTTPS API URL after a real backend deployment exists. The app no longer defaults to the browser-protected AI Studio preview URL.
- Run authenticated end-to-end tests against the deployed environment before changing the PR from Draft or merging it.

No deployment, billing change, or paid-service activation is performed by this guide.


## Durable Emergency Pause

On Vercel, Emergency Pause is persisted in the server-only `userSecuritySettings/{uid}` collection. Verified protected requests and system-status reads hydrate this authoritative state before reporting status or running protected actions. A stale client preference cannot overwrite an existing server value. If the Firestore read/write fails, protected actions fail closed and pause changes are not reported as successful. This collection is accessed through Firebase Admin only; client Firestore rules remain default-deny.

## Scheduled automation request-driven reconciliation

The automation builder now requires a local 24-hour `HH:MM` time for `scheduled_routine` and `daily_digest` rules. The backend validates the time and determines whether the rule is due once per owner's local calendar day.

- Authenticated `POST /api/automations/reconcile` processes only the verified user's due rules.
- Each daily occurrence is protected by a Firestore transaction lease with a worker token, expiry, persisted attempt ceiling, and bounded retry time.
- Emergency Pause is re-read from the server-only Firestore setting immediately before each scheduled action. If the state cannot be verified, execution fails closed.
- Opening the Automation view requests reconciliation and refreshes task, reminder, and automation state.
- Android Companion also enqueues a unique WorkManager periodic job with the platform minimum interval of 15 minutes and a connected-network constraint. It checks the signed-in Firebase UID against the paired device UID, reads authoritative system status, stops when Emergency Pause is active, and then calls the authenticated reconciliation endpoint. WorkManager is best-effort: Android may defer or skip execution because of Doze, battery restrictions, force-stop, missing network, or app lifecycle state. The configured HH:MM time is therefore a due-after time, not an exact delivery promise.
- No Vercel cron, external scheduler, billing, or paid service has been enabled. There is no guaranteed cloud execution when the phone is offline or the Companion is not running.
- Multi-device concurrency, failure recovery, action idempotency, and approval behavior still require authenticated end-to-end testing. Do not describe the feature as a reliable always-on scheduler yet.

## Reminder delivery and serverless catch-up behavior

The Android Companion already provides a device-local reminder delivery path:
- When the Companion syncs the planner, it registers upcoming reminders with Android `AlarmManager` using `setAndAllowWhileIdle`.
- The local alarm receiver checks the cached Emergency Pause and device-revocation state, then displays a reminder notification only when Android notification permission is available.
- Because alarms are local, they can fire while the phone is offline after they have been registered. This is not cloud push delivery and does not send WhatsApp messages.
- Android clears scheduled alarms on device reboot. The Companion now registers a `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED` receiver that queues a network-constrained WorkManager job. The job checks the server's authoritative Emergency Pause state, fetches the signed-in owner's reminders, and re-registers local alarms. If auth, backend configuration, or network access is unavailable, it does not invent a schedule; the worker retries transient failures and the user can reopen/sync the app.
- The Android CI build and unit-test workflow has passed for the current branch. Real-device reboot, offline alarm delivery, notification permission denial, and post-reboot catch-up tests are still required before this restoration path is considered production-verified.

Vercel reminder reconciliation remains request-driven:
- The authenticated planner dashboard and `POST /api/reminders/reconcile` reconcile reminders after planner data is hydrated from Firestore.
- This provides missed-reminder catch-up when the app opens or requests reconciliation; it is not a guaranteed server-side background scheduler.
- The in-process interval scheduler only sees UIDs loaded into that Node process's memory. It is disabled for Vercel and must not be treated as durable.
- A server-side status transition to `triggered` is not proof that an Android notification or WhatsApp message was delivered. The Android Companion reports local notification outcomes when it can reach the backend.

Release gates:
1. Validate the implemented Android boot-time alarm restoration on a real device, including Emergency Pause, device revocation, and notification permission handling.
2. Test reminder recurrence, snooze, reschedule, permission denial, reboot, offline delivery, and post-reboot catch-up on a real Android device.
3. Keep any future cloud scheduler based on indexed Firestore due-work enumeration and transaction-based occurrence leases; never scan process memory or trust a caller-supplied UID.
4. Keep provider delivery attempts and outcomes idempotent with bounded retries if a cloud delivery provider is introduced.
5. Keep scheduled automation execution gated until the Android periodic trigger, Firestore persistence of generated tasks/reminders, durable due-work leases, retry/deduplication behavior, and every supported action have passed authenticated end-to-end tests. Scheduled WhatsApp reply-draft actions remain blocked because they lack a source message event; never turn this into unattended WhatsApp sending.

No cron provider, billing, or external paid service has been enabled.

## Contact trust and WhatsApp reply safety

- Contact profiles expose an explicit Trusted Contact / Approve Contact control. Revoking trust immediately removes the contact from automatic sender matching.
- Missing legacy approval metadata is treated as untrusted by both the web client and server hydration path. Users can explicitly approve a contact in Contact Memory.
- Unknown-sender mappings reject unapproved contacts; a previously saved mapping does not override the current contact approval state.
- Android refreshes authoritative server system status immediately before dispatching a user-approved WhatsApp reply. If the server status cannot be verified, Emergency Pause is active, or the device is revoked, the reply is blocked.
- Inline RemoteInput dispatch still requires a user-initiated approval action and an active notification reply capability. If RemoteInput is unavailable, the app uses the honest clipboard/open-WhatsApp fallback; it does not silently send.
- Real-device tests are still required for pause changes during offline periods, revocation, RemoteInput availability, fallback behavior, and notification lifecycle.


## Persisted approval gate for WhatsApp reply dispatch

- The Android Companion now persists the user's explicit smart-reply approval to the authenticated backend before attempting RemoteInput or opening WhatsApp.
- The server rejects `sent_remote_input` and `opened_intent` draft transitions unless the draft is already in the `approved` state (`DRAFT_APPROVAL_REQUIRED`).
- Approved drafts cannot be edited or returned to the approval queue. Sent, opened-intent, and rejected drafts are terminal.
- A draft marked `approved` or `opened_intent` is not counted as a confirmed response. Only `sent_remote_input` updates the communication event to `responded`; opening WhatsApp is only a fallback handoff, not proof of sending.
- `sent_remote_input` records that Android successfully handed the reply payload to the active notification action through `PendingIntent.send()`. It is not a WhatsApp delivery receipt, recipient-read receipt, or independent server-side proof that the message appeared in the chat.
- Backend unit tests cover dispatch-before-approval rejection, cross-user draft access rejection, approval followed by dispatch, terminal-state protection, and rejection of manual `responded` status changes.
- Backend/Web and Android CI both passed on commit `41b66cf3062e33302651c030287c136144ae3f1f` ([Backend/Web run 50607355025](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50607355025), [Android run 50607355030](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50607355030)). Real-device RemoteInput and fallback tests remain release gates.


## Firestore client-side reply state protection

- Firestore Security Rules now reserve `approved`, `sent_remote_input`, and `opened_intent` smart-reply state transitions for the authenticated backend (Firebase Admin SDK).
- Client SDK writes cannot forge an approved reply, claim a reply was sent, or downgrade an already-approved draft to an editable/pending state.
- Backend API actions remain responsible for validating the owner, enforcing explicit approval, and persisting reply lifecycle changes.
- The policy simulator includes negative cases for client-forged approval/dispatch and approved-draft downgrade. This is a repository policy test, not a substitute for running the Firebase Emulator against the deployed rules.

- Firestore client rules also reserve the communication event `responded` state for the backend and prevent clients from forging or undoing a confirmed response. The repository policy simulator and Firestore Emulator suite cover these attempts; deployed-project verification with real authenticated accounts remains a production gate.
- Firestore also rejects client-created communication events already marked `responded`; the trusted backend must create or transition that status. The policy simulator covers create, forge, and downgrade attempts.

## Firestore Security Rules Emulator Verification

The repository includes both the fast policy simulator (firestore.rules.test.ts) and a real Firestore Emulator suite (firestore.rules.emulator.test.mjs). The emulator suite loads the checked-in firestore.rules file directly through @firebase/rules-unit-testing; it does not replace or approximate the deployed rules.

Coverage includes:
- Valid owner creation of a communication event.
- Rejection of client-created or client-updated responded event status.
- Rejection of client-created approved, sent_remote_input, and opened_intent smart-reply states.
- Rejection of client transitions from waiting_approval to protected approval/dispatch states.
- Rejection of downgrade from an already approved draft.
- Owner isolation and unverified-account denial.

GitHub Actions installs the emulator test tools temporarily with --no-save --package-lock=false, then runs:

```bash
npx firebase emulators:exec --only firestore --project demo-whatsapp-personal-ai "node --test firestore.rules.emulator.test.mjs"
```

The emulator suite, backend tests, TypeScript validation, production web build, and named-database configuration check passed together on commit 36a70865 in [Backend and Web Verification run 50603385366](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50603385366). This is CI verification against the checked-in rules, not a substitute for testing the deployed Firebase project and real authenticated accounts.


## Latest CI verification — security-check error handling

Commit `929d1aef1f7d81ba4eae402847caff0c777ab688` updates the authenticated security middleware's unexpected-error response. Explicit invalid-token and revoked-device errors retain their specific status codes; unexpected failures while checking authentication/device security now return HTTP 503 with `SECURITY_CHECK_UNAVAILABLE`, rather than incorrectly presenting a temporary infrastructure failure as an invalid login.

The latest CI runs for this commit completed successfully:
- Backend/Web push verification, including Firestore Emulator security tests, backend tests, TypeScript validation, production web build, and named Firestore configuration: [run 50615425274](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50615425274).
- Backend/Web pull-request verification: [run 50615428526](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50615428526).
- Android Companion CI, including unit tests, Debug APK assembly, and artifact upload: [run 50615428594](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50615428594).

These are CI results only. They do not verify a live Vercel/Firebase deployment or real-device WhatsApp behavior. The Debug APK remains an Actions artifact and has not been downloaded or released. PR #1 remains Draft and unmerged.


## Android Firebase runtime configuration gate

The Android application initializes Firebase from Google Services-generated string resources during application startup. A successful Kotlin compile alone does not prove Firebase is configured: without the matching `google-services.json`, the app will fail its startup configuration checks and Firebase Authentication / Firestore will not work.

Before distributing an Android APK:

- Register the Android application ID `com.whatsapppersonalai.companion` as an Android app in the same Firebase project configured by `firebase-applet-config.json`.
- Download that app's matching `google-services.json`; do not use the example template.
- For GitHub Actions builds, store its base64-encoded contents in the repository Actions secret `GOOGLE_SERVICES_JSON_B64`. The workflow writes it only during the build and removes the temporary file afterward. The secret is optional for compile-only CI, but it is mandatory for a runnable Firebase-connected APK.
- Verify the intended Firebase Authentication providers (Email/Password and/or Google) are enabled in the Firebase console and test sign-in with a dedicated test account.
- Confirm the Android app's Firebase project ID matches the backend's configured `projectId`, and that the server-side `FIREBASE_SERVICE_ACCOUNT_JSON` belongs to that same project and can access the configured named Firestore database.
- Test a clean install, registration/sign-in, token refresh, pairing, notification ingestion, and sign-out on a real device before release.

Do not commit `google-services.json` or service-account credentials. A CI-produced APK without the matching Firebase configuration is not a release candidate.
