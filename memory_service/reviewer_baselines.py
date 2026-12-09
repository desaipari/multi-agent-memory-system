"""Reviewer-requested non-LLM baselines and optional LLM metadata baseline.

Run from memory_service: python reviewer_baselines.py
Reads BENCHMARK_SCENARIOS_DIR (same dataset as VeriMem/Mem0/Zep).
"""
from __future__ import annotations
import json, os, re, statistics, time
from pathlib import Path
import requests
from dotenv import load_dotenv
load_dotenv(Path(__file__).with_name('.env'))
ROOT=Path(__file__).resolve().parents[1]
DATA=Path(os.getenv('BENCHMARK_SCENARIOS_DIR',str(ROOT/'dataset'/'scenarios'))).resolve()
OUT=Path(__file__).with_name('reviewer_baseline_results.json')
from verimem_core.config import get_expert_prior

def norm(v): return re.sub(r'[\s\-_:/.,()]+','',str(v or '').lower())
def parse_time(t):
    from datetime import datetime,timezone
    for k in ('observed_at','timestamp','timestamp_str','sys_updated_at'):
        x=t.get(k)
        if not x: continue
        try:
            z=str(x).replace('Z','+00:00')
            d=datetime.fromisoformat(z)
            return d.replace(tzinfo=timezone.utc) if d.tzinfo is None else d.astimezone(timezone.utc)
        except ValueError: pass
        for fmt in ('%d/%m/%Y %H:%M','%Y-%m-%d %H:%M:%S','%Y-%m-%d %H:%M','%Y-%m-%d'):
            try: return datetime.strptime(str(x),fmt).replace(tzinfo=timezone.utc)
            except ValueError: pass
    return None

def load_cases():
    rows=[]
    for p in sorted(DATA.glob('*.json')):
        d=json.loads(p.read_text(encoding='utf-8-sig'))
        for s in d.get('scenarios',[]):
            gt=s.get('ground_truth',{})
            if not gt.get('contradiction_expected'): continue
            turns=[t for t in s.get('turns',[]) if t.get('value') not in (None,'')]
            if len(turns)<2 or not gt.get('correct_resolution'): continue
            rows.append({'scenario_id':s.get('scenario_id'), 'family':str(s.get('scenario_id','?'))[0], 'turns':turns, 'correct':str(gt['correct_resolution']), 'entity':s.get('entity') or turns[0].get('entity'), 'fact_type':s.get('fact_type') or turns[0].get('fact_type')})
    return rows

def majority(turns):
    counts={}
    for t in turns: counts[norm(t['value'])]=counts.get(norm(t['value']),0)+1
    top=max(counts.values())
    winners=[k for k,v in counts.items() if v==top]
    if len(winners)>1: return None  # two-way ties abstain; no arbitrary tie-break
    return next(t['value'] for t in turns if norm(t['value'])==winners[0])

def latest(turns):
    dated=[(parse_time(t),i,t) for i,t in enumerate(turns) if parse_time(t)]
    if dated: return max(dated,key=lambda x:(x[0],x[1]))[2]['value']
    return turns[-1]['value']

def prior_argmax(turns,ft):
    aliases={'monitoring_agent':'delivery_agent','field_report_agent':'billing_agent','ticket_intake_agent':'intake_agent'}
    ranked=[]
    for i,t in enumerate(turns):
        agent=t.get('agent') or t.get('agent_id') or ''
        agent=aliases.get(agent,agent)
        ranked.append((get_expert_prior(agent,ft),i,t['value']))
    ranked.sort(key=lambda x:(x[0],-x[1]),reverse=True)
    if len(ranked)>1 and ranked[0][0]==ranked[1][0] and norm(ranked[0][2])!=norm(ranked[1][2]): return None
    return ranked[0][2]


def metadata_priority(turns, fact_type):
    """
    Deterministic metadata-based baseline.
    Ranking:
      1. Agent expertise prior for this fact type
      2. Direct observation over inferred observation
      3. Newer timestamp
    Abstains if conflicting values have identical rankings.
    """
    directness_scores = {
        "direct": 1.0,
        "explicit": 1.0,
        "observed": 1.0,
        "inferred": 0.5,
        "indirect": 0.5,
    }

    ranked = []

    for index, turn in enumerate(turns):
        agent = turn.get("agent") or turn.get("agent_id") or ""

        aliases = {
            "monitoring_agent": "delivery_agent",
            "field_report_agent": "billing_agent",
            "ticket_intake_agent": "intake_agent",
        }
        agent = aliases.get(agent, agent)

        prior = get_expert_prior(agent, fact_type)

        directness = (
            turn.get("directness")
            or turn.get("extraction_type")
            or "inferred"
        )
        directness = directness_scores.get(
            str(directness).lower(), 0.5
        )

        timestamp = parse_time(turn)
        timestamp_score = timestamp.timestamp() if timestamp else 0

        score = (prior, directness, timestamp_score)

        ranked.append((score, index, turn["value"]))

    if not ranked:
        return None

    ranked.sort(key=lambda item: (item[0], item[1]), reverse=True)

    best_score = ranked[0][0]

    tied = [
        item for item in ranked
        if item[0] == best_score
    ]

    tied_values = {norm(item[2]) for item in tied}

    if len(tied_values) > 1:
        return None

    return ranked[0][2]


def llm_pick(case, api_key, model):
    candidates=[]
    for t in case['turns']:
        if t['value'] not in candidates: candidates.append(t['value'])
    observations=[{'agent':t.get('agent') or t.get('agent_id'),'value':t['value'],'fact_type':t.get('fact_type') or case['fact_type'],'extraction_type':t.get('extraction_type'),'timestamp':t.get('observed_at') or t.get('sys_updated_at')} for t in case['turns']]
    prompt={'task':'Choose the best-supported candidate for this IT incident fact. Use agent role, fact type, directness and timestamps. Do not assume newest always wins. If evidence is insufficient, return ABSTAIN.','fact_type':case['fact_type'],'observations':observations,'candidate_values':candidates,'output_format':{'choice':'exact candidate string or ABSTAIN'}}
    r=requests.post('https://api.openai.com/v1/chat/completions',headers={'Authorization':f'Bearer {api_key}','Content-Type':'application/json'},json={'model':model,'temperature':0,'response_format':{'type':'json_object'},'messages':[{'role':'system','content':'You are a deterministic incident evidence adjudicator. Return only JSON.'},{'role':'user','content':json.dumps(prompt)}]},timeout=60)
    r.raise_for_status(); content=r.json()['choices'][0]['message']['content']; obj=json.loads(content)
    choice=str(obj.get('choice','ABSTAIN'))
    return None if choice.upper()=='ABSTAIN' or choice not in candidates else choice

def metrics(rows,pred):
    valid=[r for r in rows if pred.get(r['scenario_id']) is not None]
    correct=sum(norm(pred[r['scenario_id']])==norm(r['correct']) for r in valid)
    return {'n_total':len(rows),'n_returned':len(valid),'coverage':len(valid)/len(rows) if rows else None,'accuracy_on_returned':correct/len(valid) if valid else None,'effective_accuracy':correct/len(rows) if rows else None,'correct':correct}

def family_metrics(rows,pred):
    out={}
    for fam in sorted({r['family'] for r in rows}):
        group=[r for r in rows if r['family']==fam]
        out[fam]=metrics(group,pred)
    return out


def main():
    rows = load_cases()
    outputs = {}

    baselines = [
        (
            "latest_wins",
            lambda r: latest(r["turns"])
        ),
        (
            "majority_vote",
            lambda r: majority(r["turns"])
        ),
        (
            "highest_prior_source",
            lambda r: prior_argmax(
                r["turns"], r["fact_type"]
            )
        ),
        (
            "metadata_priority",
            lambda r: metadata_priority(
                r["turns"], r["fact_type"]
            )
        ),
    ]

    for name, fn in baselines:
        predictions = {
            r["scenario_id"]: fn(r)
            for r in rows
        }

        outputs[name] = {
            "metrics": metrics(rows, predictions),
            "by_family": family_metrics(rows, predictions),
            "predictions": predictions,
        }

    abstain_predictions = {
        r["scenario_id"]: None for r in rows
    }

    outputs["always_abstain"] = {
        "metrics": metrics(rows, abstain_predictions),
        "by_family": family_metrics(rows, abstain_predictions),
        "note": (
            "0% coverage by definition; "
            "safety/coverage reference."
        ),
    }

    outputs["llm_agent_metadata"] = {
        "skipped": True,
        "reason": "Optional LLM baseline omitted; API rate limits.",
    }

    result = {
        "dataset_dir": str(DATA),
        "scenario_count": len(rows),
        "results": outputs,
    }

    OUT.write_text(
        json.dumps(result, indent=2),
        encoding="utf-8"
    )

    print(
        json.dumps(
            {
                k: v.get("metrics", v)
                for k, v in outputs.items()
            },
            indent=2
        )
    )

    print("Saved", OUT)


if __name__ == "__main__":
    main()

