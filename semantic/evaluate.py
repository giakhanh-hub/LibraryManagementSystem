"""Run against an exported catalogue and the live PHP keyword endpoint. No generated metrics."""
import argparse
import json
import math
import time
import urllib.request
import urllib.parse
import os
import numpy as np


def metrics(ids, labels):
    grades = {int(k): v for k, v in labels.items()}
    top = ids[:5]
    hits = sum(grades.get(i, 0) > 0 for i in top)
    relevant = sum(v > 0 for v in grades.values())
    dcg = sum((2**grades.get(i, 0)-1)/math.log2(n+2) for n, i in enumerate(top))
    ideal = sum((2**g-1)/math.log2(n+2) for n, g in enumerate(sorted(grades.values(), reverse=True)[:5]))
    return [hits/5, hits/relevant if relevant else 0, next((1/(n+1) for n,i in enumerate(ids) if grades.get(i,0)>0),0), dcg/ideal if ideal else 0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--catalogue', required=True)
    parser.add_argument('--api', default='http://localhost:8080')
    parser.add_argument('--service', default='http://127.0.0.1:8009')
    parser.add_argument('--output', default='.local/semantic-evaluation.json')
    args = parser.parse_args()
    books = json.load(open(args.catalogue, encoding='utf-8-sig'))
    cases = json.load(open('semantic/queries.json', encoding='utf-8'))
    results = []
    for case in cases:
        row = dict(case)
        for mode in ['keyword', 'semantic']:
            start = time.perf_counter()
            if mode == 'keyword':
                url = args.api + '/api/catalogue?' + urllib.parse.urlencode({'q':case['query'],'limit':20})
                response = json.load(urllib.request.urlopen(url))['data']
            else:
                req = urllib.request.Request(args.service+'/search', data=json.dumps({'query':case['query'],'books':books}).encode(), headers={'Content-Type':'application/json','X-Semantic-Key':os.environ['SEMANTIC_KEY']})
                response = json.load(urllib.request.urlopen(req, timeout=120))
            ids = [r['id'] for r in response['items']]
            row[mode] = {'ids':ids,'ms':(time.perf_counter()-start)*1000,'metrics':metrics(ids,case['labels'])}
        hybrid = list(dict.fromkeys(row['keyword']['ids'] + row['semantic']['ids']))
        row['hybrid'] = {'ids':hybrid,'ms':row['keyword']['ms']+row['semantic']['ms'],'metrics':metrics(hybrid,case['labels'])}
        results.append(row)
    summary = {}
    for mode in ['keyword','semantic','hybrid']:
        positive = [r[mode]['metrics'] for r in results if r['labels']]
        summary[mode] = dict(zip(['precision@5','recall@5','mrr','ndcg@5'], np.mean(positive,axis=0).tolist()))
        summary[mode].update(dict(zip(['p50_ms','p95_ms'],np.percentile([r[mode]['ms'] for r in results],[50,95]).tolist())))
        negative = [r for r in results if not r['labels']]
        summary[mode]['negative_correct'] = sum(not r[mode]['ids'] for r in negative)
        summary[mode]['negative_total'] = len(negative)
    with open(args.output,'w',encoding='utf-8') as f:
        json.dump({'summary':summary,'cases':results},f,ensure_ascii=False,indent=2)
    print(json.dumps(summary,ensure_ascii=False,indent=2))


if __name__ == '__main__':
    main()
