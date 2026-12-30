"""Run against an exported catalogue and the live endpoints. No generated metrics.

keyword:  GET /api/catalogue (PHP)
semantic: POST /search on the embedding service alone
hybrid:   GET /api/catalogue?mode=semantic (PHP), the path visitors use
"""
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
    parser.add_argument('--catalogue', required=True, help='books with a copy in service, as PHP sends them')
    parser.add_argument('--queries', default='semantic/queries.json')
    parser.add_argument('--api', default='http://localhost:8080')
    parser.add_argument('--service', default='http://127.0.0.1:8009')
    parser.add_argument('--output', default='.local/semantic-evaluation.json')
    parser.add_argument('--repeat', type=int, default=3, help='requests per query and mode, for the latency figures')
    parser.add_argument('--pause', type=float, default=0.1, help='seconds between requests, outside the timing, so a rate limit is not hit')
    args = parser.parse_args()
    books = json.load(open(args.catalogue, encoding='utf-8-sig'))
    cases = json.load(open(args.queries, encoding='utf-8'))

    def page(query, mode):
        params = {'q': query, 'limit': 20} | ({'mode': 'semantic'} if mode == 'hybrid' else {})
        data = json.load(urllib.request.urlopen(args.api + '/api/catalogue?' + urllib.parse.urlencode(params), timeout=30))['data']
        if mode == 'hybrid' and data.get('search_mode') != 'semantic':
            raise SystemExit(f'fell back to keyword search for {query!r}; raise SEMANTIC_RATE_LIMIT or check the service')
        return data['items']

    def service(query):
        request = urllib.request.Request(args.service+'/search', data=json.dumps({'query':query,'books':books}).encode(),
            headers={'Content-Type':'application/json','X-Semantic-Key':os.environ['SEMANTIC_KEY']})
        return json.load(urllib.request.urlopen(request, timeout=120))['items']

    results, times = [], {mode: [] for mode in ['keyword', 'semantic', 'hybrid']}
    for case in cases:
        row = dict(case)
        for mode in times:
            for _ in range(max(1, args.repeat)):
                time.sleep(args.pause)
                start = time.perf_counter()
                items = service(case['query']) if mode == 'semantic' else page(case['query'], mode)
                times[mode].append((time.perf_counter()-start)*1000)
            ids = [r['id'] for r in items]
            row[mode] = {'ids':ids,'ms':times[mode][-1],'metrics':metrics(ids,case['labels'])}
        results.append(row)
    summary = {}
    for mode in times:
        positive = [r[mode]['metrics'] for r in results if r['labels']]
        summary[mode] = dict(zip(['precision@5','recall@5','mrr','ndcg@5'], np.mean(positive,axis=0).tolist()))
        summary[mode].update(dict(zip(['p50_ms','p95_ms'],np.percentile(times[mode],[50,95]).tolist())))
        negative = [r for r in results if not r['labels']]
        summary[mode]['negative_correct'] = sum(not r[mode]['ids'] for r in negative)
        summary[mode]['negative_total'] = len(negative)
    kinds = {}
    for kind in sorted({r['kind'] for r in results if r['labels']}):
        rows = [r for r in results if r['kind'] == kind]
        kinds[kind] = {'queries': len(rows)} | {mode: float(np.mean([r[mode]['metrics'][3] for r in rows])) for mode in times}
    with open(args.output,'w',encoding='utf-8') as f:
        json.dump({'summary':summary,'ndcg@5_by_kind':kinds,'cases':results},f,ensure_ascii=False,indent=2)
    print(json.dumps({'summary':summary,'ndcg@5_by_kind':kinds},ensure_ascii=False,indent=2))


if __name__ == '__main__':
    main()
