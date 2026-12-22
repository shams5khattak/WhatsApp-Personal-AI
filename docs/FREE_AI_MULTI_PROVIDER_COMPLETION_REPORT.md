# FREE AI MULTI-PROVIDER ROUTER — CURRENT APPROVED ROSTER
**Audit date:** 2026-12-21  
**Branch:** `deploy/vercel-compatibility-audit`

## Approved free-tier providers

The current approved roster contains exactly five providers:

| Provider | Current policy |
|---|---|
| Gemini | Primary free-eligible models; paid-only models blocked |
| Groq | Free-plan models; honor provider rate limits and cooldowns |
| SambaNova Cloud | Free access only; auto-routing remains gated on live verification |
| Cloudflare Workers AI | Enforce the 10,000 free Neurons/day cap and stop before overage |
| OpenRouter | Only `:free` / `openrouter/free` models with verified zero prompt and completion pricing |

Amazon, Alibaba/DashScope, NVIDIA, Cohere and xAI/Grok are not approved providers for this project and must not be reintroduced into the active roster or automatic rotation without explicit user authorization. Paid models and paid usage are not permitted. Provider availability and free quotas can change; a provider's presence in the code does not mean its credentials are configured or its live free quota is currently available.

## Router and safety behavior

- Provider secrets remain server-side; no provider API keys belong in web or Android client bundles.
- Routing respects the configured provider priority, third-party processing consent, verification gates, rate-limit headers, cooldowns and quota exhaustion.
- Cloudflare usage is separately tracked in Neurons; OpenRouter routing is restricted to verified zero-priced free models.
- SambaNova auto-routing requires a successful live free-access verification.
- Paid-only models, blocked providers and non-zero spending are rejected by the free-only policy.
- External provider calls require valid server environment credentials and may be unavailable even when the adapter is implemented.

## Verification boundaries

- Repository unit/integration tests cover provider allowlists, fallback and cooldown behavior, quota locks, privacy consent, pricing checks and secret isolation.
- These tests do not prove that every external provider account has active free quota. Live verification depends on the user's configured credentials and each provider's current plan.
- Latest Backend/Web CI on commit `23d4c6055e6fa812854b1eadd0f42c468856f5c6` passed: [run 50872144576](https://github.com/shams5khattak/WhatsApp-Personal-AI/actions/runs/50872144576).
- Do not enable billing or paid providers as a workaround for exhausted free quotas.
