#!/usr/bin/env python3
"""Offline, provenance-preserving audit. Historical evidence is never a current-build pass."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import subprocess

NON_ACTION = {'', 'idle', 'carry', 'walk', 'run'}
CLOSING = {'cheer', 'wave', 'bow', 'clap', 'hug'}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def longest(samples, predicate):
    """Contiguous sampled support only; never bridge missing >0.5s samples."""
    best = elapsed = 0
    previous = None
    previous_ok = False
    for sample in samples:
        dt = sample['t'] - previous if previous is not None else 0
        ok = predicate(sample)
        if ok:
            elapsed = elapsed + dt if previous_ok and 0 < dt <= .5 else 0
            best = max(best, elapsed)
        else:
            elapsed = 0
        previous = sample['t']
        previous_ok = ok
    return round(best, 2)


def assess(trace, required_props):
    samples = trace.get('samples', [])
    observed = {o['name'] for o in trace.get('objects', [])}
    # Contract of the archived harness: warmup is 120+60+80 50ms ticks.
    # Ledger events use world time, unlike scenario-relative samples and shots.
    offset = trace.get('eventTimeOffset', 13)
    events = [dict(e, name=o['name'], relative_t=e['t'] - offset)
              for o in trace.get('objects', []) for e in o.get('events', [])]
    errors = trace.get('errors', []) + trace.get('pageErrors', [])
    completion = bool(trace.get('started') and trace.get('reason') == 'done'
                      and trace.get('ok') is True and not trace.get('timedOut')
                      and trace.get('dur', math.inf) <= trace.get('maxDur', 0)
                      and not errors and not trace.get('violations'))
    names = {a[0] for s in samples for a in s.get('a', [])}
    dwell = 0
    closing = 0
    poses = set()
    for name in names:
        def actor(s):
            return next((a for a in s.get('a', []) if a[0] == name and not a[6]), None)
        def active(s):
            a = actor(s)
            # task attribution prevents post-release ordinary life counting as scenario action.
            return bool(a and a[8] == 'hap:' + trace['id'] and a[4] not in NON_ACTION)
        previous_actor = None
        previous_t = None
        stationary_times = set()
        for s in samples:
            a = actor(s)
            if a and previous_actor and previous_t is not None:
                dt = s['t'] - previous_t
                if 0 < dt <= .5 and math.hypot(a[1] - previous_actor[1], a[2] - previous_actor[2]) / dt < .5:
                    stationary_times.add(s['t'])
            previous_actor, previous_t = a, s['t']
        dwell = max(dwell, longest(samples, lambda s: active(s) and s['t'] in stationary_times))
        closing = max(closing, longest(samples, lambda s: active(s) and actor(s)[4] in CLOSING
                                      and s['t'] >= trace.get('dur', 0) * .5))
        poses.update(a[4] for s in samples for a in s.get('a', [])
                     if a[0] == name and not a[6] and a[8] == 'hap:' + trace['id']
                     and a[4] not in NON_ACTION)
    dwell = max(dwell, longest(samples, lambda s: s.get('work', 0) > 0))
    late_returns = [e for e in events if e['event'] in {'return', 'transfer', 'pack'}
                    and trace.get('dur', 0) * .5 <= e['relative_t'] <= trace.get('dur', 0) + .5]
    # A remove event is cleanup, not a narrative ending. Ledger count alone does not prove visibility.
    resolution = bool(late_returns or closing >= 2 or trace.get('ledgerDelta', 0))
    figures = any(s.get('f') for s in samples)
    conditional_tools = trace['id'] == 'recover'
    prop_status = ('conditional-supported' if set(required_props) & observed else 'unverified') if conditional_tools else (
        'not-required' if not required_props else 'supported' if set(required_props) <= observed else 'gap')
    return {
        'completion': 'pass' if completion else 'fail',
        'animation': 'unverified',  # pose labels and positions are not mixer/bone telemetry
        'action': 'supported' if poses or any(s.get('work', 0) for s in samples) else 'unverified',
        'poses': sorted(poses), 'legacy_figures': figures,
        'dwell': 'supported' if dwell >= 3 else 'gap', 'action_dwell_seconds': dwell,
        'ending': 'supported-proxy' if resolution else 'unverified',
        'closing_dwell_seconds': closing,
        'late_resolution_events': late_returns,
        'props': prop_status,
        'prop_requirement_mode': 'damage-dependent tool alternatives' if conditional_tools else 'all-listed',
        'required_props': required_props, 'observed_props': sorted(observed),
        'missing_required_props': [] if conditional_tools else sorted(set(required_props) - observed),
        'unexercised_tool_alternatives': sorted(set(required_props) - observed) if conditional_tools else [],
        'event_time_offset': offset,
        'limits': ['No bone/clip telemetry; poses cannot prove animation.',
                   'Action dwell is a trace proxy, not guaranteed visible or stationary.',
                   'Ledger and return events cannot prove a readable ending.'],
    }


def run(root, repo, out):
    catalog = json.loads((root / 'scenarios.json').read_text())
    manifest = json.loads((repo / 'docs/scenario-props-manifest.json').read_text())
    requirements = {x['id']: x['props'] for x in manifest['scenarios'] + manifest['everyday']}
    trace_paths = defaultdict(list)
    for p in sorted(root.rglob('trace.json')):
        if not {'repo', 'node_modules', '.git'} & set(p.relative_to(root).parts):
            trace_paths[json.loads(p.read_text())['id']].append(p)
    verdict_paths = {json.loads(p.read_text())['id']: p for p in sorted(root.rglob('*.verdict.json'))}
    spec_paths = {p.name.removesuffix('.spec.md'): p for p in sorted(root.rglob('*.spec.md'))}
    rows = []
    for scenario in catalog['scenarios']:
        sid = scenario['id']
        paths = trace_paths[sid]
        # Preserve all runs. Prefer reviewed neon/work evidence, not filesystem mtime.
        paths.sort(key=lambda p: ('/neon/work/' not in str(p), str(p)))
        variants = []
        for path in paths:
            trace = json.loads(path.read_text())
            shots = [path.parent / x['file'] for x in trace.get('shots', [])]
            variants.append({'trace': str(path), 'sha256': digest(path), 'recorded_repo': trace.get('repo'),
                             'seed': trace.get('seed'), 'mode': trace.get('mode'), 'weather': trace.get('weather'),
                             'shot_count': len(shots), 'existing_shots': sum(p.is_file() for p in shots),
                             'assessment': assess(trace, requirements.get(sid, []))})
        vp, sp = verdict_paths.get(sid), spec_paths.get(sid)
        visual = json.loads(vp.read_text()) if vp else None
        gaps = []
        if not variants:
            gaps.append('missing-trace')
        else:
            assessment = variants[0]['assessment']
            for key in ['completion', 'props', 'dwell', 'ending', 'action', 'animation']:
                if assessment[key] in {'gap', 'unverified', 'fail'}:
                    gaps.append('trace:' + key + ':' + assessment[key])
        if visual:
            for key in ['why', 'do', 'end', 'dwell']:
                if isinstance(visual.get(key), (int, float)) and visual[key] < 2:
                    gaps.append('visual:' + key)
            if visual.get('verdict') != 'pass':
                gaps.append('visual:' + str(visual.get('verdict')))
        else:
            gaps.append('missing-visual-verdict')
        if not sp:
            gaps.append('missing-spec')
        if sid not in requirements:
            gaps.append('missing-manifest-entry')
        rows.append({'id': sid, 'category': scenario['cat'], 'quality': 'not-certified',
                     'current_build': 'unverified-historical-evidence', 'gaps': gaps, 'runs': variants,
                     'visual': {'path': str(vp), 'sha256': digest(vp), 'verdict': visual.get('verdict'),
                                'scores': {k: visual.get(k) for k in ['why', 'do', 'end', 'dwell']},
                                'missing': visual.get('missing'), 'images_viewed': visual.get('images_viewed', [])}
                     if vp else None,
                     'spec': {'path': str(sp), 'sha256': digest(sp), 'status': 'proposal-not-implementation-proof',
                              'text': sp.read_text()} if sp else None})
    counts = {
        'scenarios': len(rows), 'trace_files': sum(len(r['runs']) for r in rows),
        'scenarios_with_trace': sum(bool(r['runs']) for r in rows),
        'scenarios_with_visual_verdict': sum(r['visual'] is not None for r in rows),
        'scenarios_with_spec': sum(r['spec'] is not None for r in rows),
        'scenarios_with_existing_shots': sum(any(v['existing_shots'] for v in r['runs']) for r in rows),
        'primary_shots': sum(r['runs'][0]['existing_shots'] for r in rows if r['runs']),
        'completion': dict(Counter(r['runs'][0]['assessment']['completion'] for r in rows if r['runs'])),
        'historical_visual_verdict': dict(Counter(r['visual']['verdict'] for r in rows if r['visual'])),
        'trace_dimensions': {k: dict(Counter(r['runs'][0]['assessment'][k] for r in rows if r['runs']))
                             for k in ['animation', 'action', 'props', 'dwell', 'ending']},
        'gap_counts': dict(Counter(g for r in rows for g in r['gaps'])),
        'quality_certified': 0, 'current_build_verified': 0,
    }
    assert counts['scenarios'] == 101, counts
    head = subprocess.check_output(['git', '-C', str(repo), 'rev-parse', 'HEAD'], text=True).strip()
    result = {'schema': 1, 'catalog_sha256': digest(root / 'scenarios.json'),
              'manifest_sha256': digest(repo / 'docs/scenario-props-manifest.json'),
              'catalog_head': catalog['repoHead'], 'target_head': head,
              'scope': 'Historical evidence against current manifest; no current-build runtime certification.',
              'counts': counts, 'scenarios': rows}
    out.mkdir(parents=True, exist_ok=True)
    (out / 'results.json').write_text(json.dumps(result, indent=2) + '\n')
    lines = ['# Scenario quality evidence audit', '', result['scope'], '',
             'Completion and quality are separate. Unknown evidence is never a pass.', '',
             '## Counts', '', '```json', json.dumps(counts, indent=2), '```', '',
             '## Per-scenario evidence and gaps', '',
             '| Scenario | Completion | Trace props | Trace dwell (s) | Historical visual | Spec | Gaps |',
             '|---|---|---|---:|---|---|---|']
    for row in rows:
        a = row['runs'][0]['assessment'] if row['runs'] else {}
        lines.append('| ' + ' | '.join([row['id'], a.get('completion', 'missing'), a.get('props', 'missing'),
                                      str(a.get('action_dwell_seconds', '')), row['visual']['verdict'] if row['visual'] else 'missing',
                                      'proposal' if row['spec'] else 'missing', ', '.join(row['gaps'])]) + ' |')
    (out / 'report.md').write_text('\n'.join(lines) + '\n')
    print(json.dumps(counts, indent=2))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--evidence', type=Path, default=Path('/home/mm/.cache/mw-work/scenario-audit'))
    parser.add_argument('--repo', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--out', type=Path, default=Path(__file__).parent / 'out')
    args = parser.parse_args()
    run(args.evidence, args.repo, args.out)
