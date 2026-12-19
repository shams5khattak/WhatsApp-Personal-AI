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

- Durable scheduled reminders and automation execution need an external scheduler. The in-process scheduler is intentionally disabled in serverless execution.
- Android Companion must be configured with the verified public HTTPS API URL after a real backend deployment exists. The app no longer defaults to the browser-protected AI Studio preview URL.
- Run authenticated end-to-end tests against the deployed environment before changing the PR from Draft or merging it.

No deployment, billing change, or paid-service activation is performed by this guide.


## Reminder scheduler behavior and release blocker

The current reminder reconciliation is request-driven in the serverless deployment:
- The authenticated planner dashboard and `POST /api/reminders/reconcile` reconcile reminders after the user's planner data has been hydrated from Firestore.
- This provides catch-up when the user opens the planner or the client explicitly requests reconciliation; it is not a guaranteed background delivery service.
- The in-process interval scheduler only sees UIDs loaded into that Node process's memory. It is disabled for Vercel and must not be treated as a durable scheduler.
- A scheduler callback is not currently wired to a durable notification-delivery provider. A reminder changing to `triggered` is not proof that a push notification or WhatsApp message was delivered.

Do not enable a Vercel cron endpoint that merely scans process memory or trusts a caller-supplied UID. A production scheduler must:
1. Enumerate due work from a trusted, indexed Firestore query (or a durable per-user schedule index), not an in-memory UID list.
2. Acquire a Firestore transaction-based lease/claim for each reminder occurrence so overlapping cron invocations cannot dispatch it twice.
3. Re-check owner, current reminder status, occurrence key, notification permission, and Emergency Pause before claiming or dispatching.
4. Persist the claim, attempt, provider response, and final delivery status; make retries idempotent and bounded.
5. Define a real delivery channel and honest failure behavior. Do not silently send WhatsApp messages; user approval and Android RemoteInput restrictions remain in force.
6. Include tests for concurrent claims, expired leases, retries, recurrence, permission denial, Emergency Pause, and cross-owner isolation.

Until those requirements are implemented and verified against a deployed Firebase/Vercel environment, scheduled reminders and automations remain a release blocker. No cron provider, billing, or external paid service has been enabled.
