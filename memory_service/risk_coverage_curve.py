"""Risk-coverage curve for frozen VeriMem benchmark predictions."""
import csv,json,os
from pathlib import Path
from dotenv import load_dotenv
load_dotenv(Path(__file__).with_name('.env'))
BASE=Path(__file__).resolve().parent
source=Path(os.getenv('VERIMEM_BENCHMARK_OUTPUT',str(BASE/'verimem_benchmark_results.json'))).resolve()
out=BASE/'risk_coverage_curve.csv'
data=json.loads(source.read_text(encoding='utf-8'))
rows=data.get('results',[])
N=len(rows)
thresholds=[(s,m) for s in [0.20,0.25,0.30,0.35,0.40,0.45,0.50] for m in [0.05,0.10,0.15,0.20,0.25,0.30]]
with out.open('w',newline='',encoding='utf-8') as f:
 w=csv.DictWriter(f,fieldnames=['min_score','min_margin','coverage','selective_accuracy','selective_risk','n_resolved','n_correct','n_total']);w.writeheader()
 # Always-abstain reference
 w.writerow({'min_score':'inf','min_margin':'inf','coverage':0,'selective_accuracy':'','selective_risk':'','n_resolved':0,'n_correct':0,'n_total':N})
 for score,margin in thresholds:
  selected=[r for r in rows if float(r.get('winner_score') or 0)>=score and float(r.get('margin') or 0)>=margin]
  correct=sum(bool(r.get('is_correct')) for r in selected)
  n=len(selected)
  w.writerow({'min_score':score,'min_margin':margin,'coverage':n/N if N else 0,'selective_accuracy':correct/n if n else '', 'selective_risk':1-correct/n if n else '', 'n_resolved':n,'n_correct':correct,'n_total':N})
print(f'Wrote {out}; scenarios={N}; points={len(thresholds)+1}')
