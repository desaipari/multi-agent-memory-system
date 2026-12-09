"""Generate a balanced 120-case synthetic external-memory benchmark.

IMPORTANT: these are controlled, template-derived scenarios, NOT 120 independent
real-world incidents. The generator preserves 4 scenario families and their
source/temporal logic while varying incident identifiers, values and timestamps.
For statistical inference, treat the original template/archetype as a cluster.
"""
from __future__ import annotations
import argparse, copy, json, random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "dataset" / "scenarios"
OUT = ROOT / "dataset" / "benchmark120" / "scenarios"
SEED = 20261208
COUNTS = {"A": 30, "F": 30, "G": 30, "H": 30}
FILES = {
 "A": "category_A_direct_conflict.json",
 "F": "category_F_stale_source.json",
 "G": "category_G_intake_vs_billing.json",
 "H": "category_H_delivery_vs_billing.json",
}
VALUE_POOLS = {
 "priority": ["1 - Critical", "2 - High", "3 - Moderate", "4 - Low"],
 "urgency": ["1 - High", "2 - Medium", "3 - Low"],
 "impact": ["1 - High", "2 - Medium", "3 - Low"],
 "state": ["New", "In Progress", "Resolved", "Reopened", "Closed"],
 "category": ["Software", "Hardware", "Network", "Database", "Security"],
 "assignment_group": ["Network Operations", "Desktop Support", "Database Team", "Security Operations", "Cloud Platform"],
 "resolved_by": ["Network Team", "Desktop Support", "Database Team", "Security Operations", "Cloud Platform"],
}

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--seed',type=int,default=SEED)
    ap.add_argument('--output',type=Path,default=OUT)
    args=ap.parse_args()
    rng=random.Random(args.seed)
    all_rows=[]
    family_templates={}
    for fam,filename in FILES.items():
        data=json.loads((SOURCE/filename).read_text(encoding='utf-8-sig'))
        family_templates[fam]=data['scenarios']
    counter=1
    for fam,count in COUNTS.items():
        templates=family_templates[fam]
        for j in range(count):
            base=copy.deepcopy(templates[j % len(templates)])
            sid=f"{fam}120_{j+1:03d}"
            old_id=base.get('scenario_id','template')
            base['scenario_id']=sid
            base['template_parent']=old_id
            base['benchmark_split']='external_hosted_120'
            base['synthetic_variant']=True
            turns=base['turns']
            entity=f"SYNTH_INC{counter:06d}"
            counter+=1
            for t in turns:
                t['entity']=entity
            ft=base.get('fact_type') or turns[0].get('fact_type','priority')
            base['fact_type']=ft
            pool=VALUE_POOLS.get(ft, [f"Synthetic {ft} option {i}" for i in range(1,7)])
            chosen=rng.sample(pool, k=2)
            # A/F: explicitly create timestamp-ordered observations; ground truth is latest.
            if fam in {'A','F'}:
                # Keep original agent identity and extraction type, but ensure two distinct values.
                turns[0]['value']=chosen[0]
                turns[1]['value']=chosen[1]
                day=1+rng.randrange(20)
                month=1+rng.randrange(10)
                from datetime import datetime, timedelta
                start=datetime(2025,1,1,8,0)+timedelta(days=(counter*3)%300,minutes=rng.randrange(60))
                if fam=='F' and j%2==1:
                    # F stale-source variant: older observation is second in list, newer is first.
                    turns[0]['sys_updated_at']=(start+timedelta(days=5)).strftime('%d/%m/%Y %H:%M')
                    turns[1]['sys_updated_at']=start.strftime('%d/%m/%Y %H:%M')
                    base['ground_truth']['correct_resolution']=turns[0]['value']
                    base['ground_truth']['resolution_type']='newer_timestamp_wins'
                else:
                    turns[0]['sys_updated_at']=start.strftime('%d/%m/%Y %H:%M')
                    turns[1]['sys_updated_at']=(start+timedelta(days=2)).strftime('%d/%m/%Y %H:%M')
                    base['ground_truth']['correct_resolution']=turns[1]['value']
                    base['ground_truth']['resolution_type']='latest_direct_value' if fam=='A' else 'newer_timestamp_wins'
            else:
                # G/H: preserve who supplied each candidate and direct/inferred status.
                turns[0]['value']=chosen[0]
                turns[1]['value']=chosen[1]
                winning_value=chosen[0] if base['ground_truth']['correct_resolution']==templates[j % len(templates)]['turns'][0]['value'] else chosen[1]
                base['ground_truth']['correct_resolution']=winning_value
                winning_turn=next(t for t in turns if t['value']==winning_value)
                base['ground_truth']['winning_agent']=winning_turn.get('agent')
                base['ground_truth']['resolution_type']='source_authority'
                base['ground_truth']['reason']=f"Synthetic source-authority variant based on archetype {old_id}; winning source role and extraction directness are retained."
            base['entity']=entity
            all_rows.append(base)
    # deterministic, family-balanced interleaving
    rng.shuffle(all_rows)
    assert len(all_rows)==120
    assert len({x['scenario_id'] for x in all_rows})==120
    args.output.mkdir(parents=True,exist_ok=True)
    payload={
      'benchmark_name':'VeriMem External Memory Comparison Benchmark v1',
      'seed':args.seed,
      'scenario_count':120,
      'family_counts':COUNTS,
      'provenance':'Synthetic controlled variants derived from 18 A/F/G/H archetypes in dataset/scenarios. Not 120 independent real-world records.',
      'scenarios':all_rows,
    }
    out=args.output/'verimem_external_120.json'
    out.write_text(json.dumps(payload,indent=2,ensure_ascii=False),encoding='utf-8')
    print(f'Wrote {len(all_rows)} scenarios to {out}')
    print('Family counts:',COUNTS)
    print('WARNING: 120 rows are clustered under 18 source archetypes; do not use naive independent-scenario significance tests.')
if __name__=='__main__': main()
