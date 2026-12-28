"""Answers .cache/scratch/jobs.json with Codex: python3 run_codex.py <effort> <out.json> [max jobs]"""
import json, subprocess, sys, os, tempfile, time
from concurrent.futures import ThreadPoolExecutor
effort, out = sys.argv[1:3]
jobs = json.load(open('.cache/scratch/jobs.json'))[: int(sys.argv[3]) if len(sys.argv) > 3 else None]
def strict(s):
    """OpenAI's strict schemas: every property required (an optional one may be null), no `const`, `type` on enums."""
    if isinstance(s, list): return [strict(x) for x in s]
    if not isinstance(s, dict): return s
    if 'const' in s: return {'type': 'string', 'enum': [s['const']]}
    if 'enum' in s: return {'type': 'string', 'enum': s['enum']}
    if s.get('type') == 'object':
        req = s['required']
        return {'type': 'object', 'additionalProperties': False, 'required': list(s['properties']),
                'properties': {k: strict(v) if k in req else {'anyOf': [strict(v), {'type': 'null'}]} for k, v in s['properties'].items()}}
    return {k: strict(v) for k, v in s.items()}
def clean(v):
    if isinstance(v, list): return [clean(x) for x in v]
    if isinstance(v, dict): return {k: clean(x) for k, x in v.items() if x is not None}
    return v
def run(j):
    with tempfile.TemporaryDirectory() as d:
        open(f'{d}/schema.json', 'w').write(json.dumps(strict(j['schema'])))
        open(f'{d}/system.md', 'w').write(j['system'])
        t = time.time()
        r = subprocess.run(['codex', 'exec', '-m', 'gpt-6.3-astra', '--effort', effort, '-s', 'read-only', '--skip-git-repo-check', '--ephemeral',
            '--ignore-user-config', '--ignore-rules', '--no-subagents', '--json', '-C', d, '-c', f'model_instructions_file="{d}/system.md"',
            '--output-schema', f'{d}/schema.json', '-o', f'{d}/out.json', '-'], input=json.dumps(j['group']), capture_output=True, text=True)
        usage = [json.loads(l)['usage'] for l in r.stdout.splitlines() if '"turn.completed"' in l]
        base = {'id': j['id'], 'kind': j['kind'], 'n': len(j['group']), 'secs': round(time.time() - t), 'usage': usage}
        try: return {**base, 'answers': clean(json.load(open(f'{d}/out.json')))['comments']}
        except Exception as e: return {**base, 'error': f'{e} {r.stdout[-600:]} {r.stderr[-600:]}'}
with ThreadPoolExecutor(4) as p: rs = list(p.map(run, jobs))
json.dump(rs, open(out, 'w'))
for r in rs: print(effort, r['id'], r['kind'], r['n'], len(r.get('answers', [])), r['secs'], 's', r['usage'], r.get('error', ''))
