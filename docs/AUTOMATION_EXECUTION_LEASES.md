# Durable automation execution leases

The automationExecutionLeases collection provides server-only, transaction-based occurrence claims for a future scheduled automation worker.

- A lease document ID is a SHA-256 digest of the verified owner UID, rule ID, and stable occurrence key.
- Claiming is transactional. A live claim blocks a second worker; an expired claim may be recovered.
- Each claim receives a random worker token. Settlement requires the same owner and token, and an unexpired lease, so a stale worker cannot overwrite a newer attempt.
- Retryable outcomes persist a nextAttemptAt timestamp. Terminal completed/failed outcomes cannot be claimed again.
- Attempts are bounded by caller-supplied policy and a hard implementation cap.

These are persistence primitives only. They are not connected to a scheduler, due-rule enumerator, approval workflow, or delivery provider. Do not enable scheduled automation execution or represent it as active until those pieces are implemented, indexed, integrated, and tested end-to-end. No cron provider, paid service, billing, deployment, or merge is enabled by this change.
