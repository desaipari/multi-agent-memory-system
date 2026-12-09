# VeriMem: reviewer-response experiment pack (120-case extension)

## What this pack changes

- Adds `dataset/generate_external_120.py` to create a 120-row controlled comparison set: 30 each from A, F, G and H families.
- Adds a configurable dataset directory to the existing VeriMem, Mem0 and Zep benchmark runners (`BENCHMARK_SCENARIOS_DIR`). The default remains the original `dataset/scenarios`.
- Adds `reviewer_baselines.py` for latest-wins, majority vote, highest-prior-source, always-abstain, and an optional LLM with agent metadata.
- Adds `benchmark.env.example`. Copy it to `.env` in this `memory_service` folder and put API keys there. `.env` is local only and must never be committed.

## Scientific limitation you must disclose

The 120 cases are **synthetic controlled variants derived from the 18 A/F/G/H scenario archetypes** already in this repository. They are not 120 independent real incident records. There are 30 per family to avoid the old 6 A/F versus 12 G/H imbalance, but the variants remain clustered under 18 source templates. Report both the 120 scenario count and the 18 archetype count. Use template-cluster bootstrap or report descriptive intervals; do not claim 120 independent real-world samples or use a naive independent-scenario significance test. For a truly independent 120-case test, source and manually adjudicate 120 new incidents (or an external dataset) after freezing the protocol.

## Windows PowerShell setup

From the project root:

```powershell
cd .\memory_service
# If venv is already active, keep it active.
python -m pip install -r requirements.txt
python -m pip install -U mem0ai zep-cloud python-dotenv requests
Copy-Item .\benchmark.env.example .\.env
notepad .\.env
```

Fill in `MEM0_API_KEY`, `ZEP_API_KEY`, and optionally `OPENAI_API_KEY`. Do not include quotes around values in `.env`. The Mem0 and Zep API keys are provider keys; the optional OpenAI key is only for the LLM-with-agent-metadata baseline. Do not paste keys into source files, screenshots, Git commits, or ChatGPT.

The scripts load `memory_service/.env`. The new run directory `benchmark_runs_120` keeps 120-case results separate from legacy 18-case runs. Make sure `.env` is in `.gitignore` (the repository's existing `.gitignore` should be checked; add `.env` and `*.env` if absent).

## Generate the 120-case dataset

From `memory_service`:

```powershell
python ..\dataset\generate_external_120.py --seed 20261208
```

It creates `dataset/benchmark120/scenarios/verimem_external_120.json`.

The generator is deterministic for a fixed seed. Do not change the seed after inspecting model results. Record the seed, generator version and file SHA-256 in the paper appendix.

## Run the three memory systems on exactly the same 120 cases

The `.env` file should contain:

```dotenv
BENCHMARK_SCENARIOS_DIR=../dataset/benchmark120/scenarios
BENCHMARK_LIMIT=0
BENCHMARK_CLEANUP=1
BENCHMARK_OUTPUT_DIR=benchmark_runs_120
VERIMEM_BENCHMARK_OUTPUT=verimem_benchmark_results_120.json
```

Then run each system five times, one run at a time (the existing scripts create numbered JSON files in `memory_service/benchmark_runs`):

```powershell
python benchmark_verimem.py
python risk_coverage_curve.py
python benchmark_mem0.py
python benchmark_zep.py
python aggregate_external_benchmarks.py
```

Repeat the three commands until there are five fresh run files per system. Do not mix old 18-case files with new 120-case files in the same aggregate. Move the old run files into `benchmark_runs\legacy_18_case\` before beginning, or create a clean `benchmark_runs_120` directory and update the runners' output path consistently. Preserve raw JSON outputs.

Mem0 and Zep may incur API charges. Start with a smoke test by setting `BENCHMARK_LIMIT=2`, confirm ingestion, retrieval and cleanup, then set it to `0` for all 120. Do not run parallel jobs against shared provider memory namespaces. The scripts use unique run/scenario namespaces and cleanup; verify cleanup succeeded in logs.

## Run reviewer baselines

```powershell
python reviewer_baselines.py
```

The optional LLM baseline runs only if `OPENAI_API_KEY` is present. It uses a fixed model name from `LLM_BASELINE_MODEL`, temperature 0, agent metadata, timestamps, extraction directness and the same candidate list. Record the exact model/version, prompt, date and failures. If the model endpoint or model name is unavailable, use a currently available model but freeze it before running all cases.

## Metrics and reporting rules

For every method report:

- Top-1 candidate accuracy (where a candidate is returned)
- Retrieval/decision coverage
- Effective accuracy over all cases (abstentions count as not correct for this metric)
- Accuracy on newer-correct cases and wrong-newer safety for A/F only
- Per-family accuracy (A, F, G, H)
- API success rate, retrieval coverage, latency median and p95
- Mean and sample SD across five runs for stochastic APIs; do not treat five runs as five times as many independent scenarios

For VeriMem additionally report auto-resolution coverage, auto-resolution accuracy, contested rate, and ambiguous-case contest rate. For always-abstain report 0 coverage; it is not meaningful to report 100% accuracy among returned cases because it returns nothing.

## Reviewer-requested ablations for Pari

The repository already contains `run_v2_component_ablation_30seeds.py`, `results_v2_component_ablation/component_ablation_30seeds.json`, formula-ablation outputs, 30-seed DEV runs, and calibration artifacts. Audit those artifacts first and avoid rerunning or claiming new work until checking the exact configuration and seeds. Complete/verify these ablations under the frozen V2 protocol:

1. Full model.
2. No corroboration.
3. No directness term.
4. No temporal penalty.
5. Fixed/non-contextual per-agent trust versus learned contextual trust.
6. Oracle trust (upper bound, explicitly not deployable).
7. Verified-feedback sensitivity: 0, 25, 50, 100, 300 outcomes per agent/fact bucket.
8. Simple baselines: latest-wins, majority, highest prior-source, always abstain, and LLM with metadata.

Keep candidate ranking separate from selective auto-resolution. Calibrate thresholds on CAL only; freeze them; evaluate once on locked test. Do not tune on the hosted 120-case comparison.

## Sera security/integration audit: status in uploaded ZIP

The uploaded ZIP does **not** contain the completed HMAC migration: `main.py` still uses plain SHA-256 in `hash_value`, `CORSMiddleware` still has `allow_origins=["*"]`, and `access_control.py` has fact-type filtering but the API routes need authentication/authorization review. `source_group` is present in the pure `Observation` type and resolver tests, but the displayed `fact_to_observation()` adapter in this ZIP does not pass `source_group`. Qdrant payload stores `fact_id`, `entity_hash`, `fact_type`, and `agent_id`; the vector itself is generated from `fact_type + value`, so document exactly what can be inferred from embeddings.

Do not tell reviewers Sera's security tasks are complete until these are actually implemented and tested. Before migration, back up PostgreSQL and Qdrant. HMAC migration needs a stable secret (`VERIMEM_HMAC_KEY`), consistent key versioning, a controlled re-hash/mapping migration, and a rollback plan; changing the hash function without migrating existing rows will make old facts unreachable. Restrict CORS to the dashboard origin, require API authentication, enforce RBAC on every read/write/admin route, protect reset/audit endpoints, and add tests for unauthenticated access, role escalation, cross-agent reads, CORS and key rotation. Do not expose the HMAC key to the dashboard.

## Literature/methodology mapping

Use the existing paper's method as the project's primary protocol: 30 independent DEV seeds; 30 fresh CAL seeds; 42 score/margin pairs; predeclared constraints of >=90% accuracy among auto-resolutions and >=95% ambiguous contest rate; select maximum coverage among qualifying pairs; lock thresholds before final test. Report mean, sample SD and 95% CI across seed-level runs. For hosted APIs, five isolated executions; Wilson intervals for scenario proportions; exact paired McNemar for deterministic paired outputs where assumptions apply. The current 120 set is template-derived, so cluster by archetype.

Related benchmarks in the literature survey: LoCoMo and LongMemEval motivate temporal/multi-session memory testing; MemConflict motivates contradiction-focused evaluation; GroupMemBench motivates multi-participant conflict testing; TOKI motivates bitemporal update handling. Mem0's public benchmark harness evaluates LoCoMo, LongMemEval and BEAM; these are broader memory recall benchmarks, not direct substitutes for the ITSM contradiction task. Zep/Graphiti's temporal graph stores episodes and validity information; therefore report raw retrieval and a separately defined current-valid interpretation, with the exact same evidence and no hidden human ground truth fed to the system.

## Reproducibility checklist

- Freeze source commit/hash, Python and package versions, Mem0/Zep API versions, LLM model IDs, prompt, run date, seed and dataset checksum.
- Each run starts with isolated memory namespace and no cross-run leakage.
- Ground truth is never passed to Mem0, Zep or LLM baseline.
- Same scenario evidence order and metadata are passed to all systems.
- Report missing/API-failed outputs; do not silently drop failed scenarios.
- Report the synthetic/archetype limitation prominently.
- Keep all raw per-scenario outputs, not only aggregate percentages.
