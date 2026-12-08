# Sera security integration patch

This patch completes the repository-level integration gaps found in the supplied snapshot.

## Files changed
- `memory_service/models.py`: adds `Fact.source_group`.
- `memory_service/main.py`: uses namespaced HMAC-SHA256 for new entity/value pseudonyms, keeps legacy SHA-256 entity reads working, persists source groups, and adds a repeatable additive DB column migration.
- `agent_pipeline/memory_client.py`: sends `X-API-Key` on agent requests and passes source-group metadata.
- `dashboard/src/api.js`: adds the API-key header from a Vite environment variable.
- `memory_service/tests/test_security_auth.py`: adds API-key authentication tests.
- `.env.example`, `dashboard/.env.example`: safe configuration templates.

## Setup
1. Back up the database before updating.
2. Copy root `.env.example` to `.env` and replace every placeholder. Generate `VERIMEM_HMAC_KEY` with at least 32 random bytes. Keep the same HMAC key across restarts and deployments.
3. Give each agent only its own API key and role. Set `VERIMEM_API_KEY` in that agent process to the matching key.
4. Copy `dashboard/.env.example` to `dashboard/.env.local` and use a least-privilege dashboard key for local/demo use. Vite embeds `VITE_*` values in browser assets: this is NOT a production secret store. For production, put the dashboard behind a backend-for-frontend/session-auth proxy and do not expose an admin key to browsers.
5. Restart the API. The additive migration adds `source_group` if missing.
6. Run tests from `memory_service`: `python -m pytest tests/ -v`.

## HMAC and existing data
New writes use keyed HMAC pseudonyms. Existing SHA-256 entity hashes remain readable through dual-hash lookup; new writes are not retroactively rehashed. Existing `value_hash` values remain legacy hashes until rewritten by new writes. Do not change or lose `VERIMEM_HMAC_KEY`, because new HMAC pseudonyms cannot be reproduced without it.

## Important privacy limitation
PostgreSQL still stores `Fact.raw_value` in plaintext because the resolver and dashboard currently need the original value. Qdrant stores embeddings derived from fact text. HMAC protects identifiers/hashes against offline guessing; it does NOT encrypt raw values or make embeddings anonymous. Restrict database/Qdrant access, backups, logs, and network access. A full at-rest encryption design requires a separate key-management and application-level decryption change.

## API role map already present in this snapshot
- agent/admin: write and action checks
- agent/admin/auditor: read (with `readable_by` filtering)
- human_resolver/admin: resolve
- admin/auditor: dashboard-wide facts, conflicts, agents, audit, gate logs, resolution feed
- admin: reset
- health: public

Review the route policy before deployment and create a dedicated dashboard role if dashboard access should be narrower than auditor/admin.
