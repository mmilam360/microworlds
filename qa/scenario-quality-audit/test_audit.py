import copy
import json
from pathlib import Path
import unittest

from audit import assess, longest


class QualityControls(unittest.TestCase):
    def fixture(self):
        samples = []
        for i in range(81):
            t = i / 4
            pose = 'hammer' if 2 <= t <= 10 else 'cheer' if 14 <= t <= 18 else 'idle'
            samples.append({'t': t, 'a': [['Ada', 0, 0, 0, pose, '', 0, 'perform', 'hap:control', .05]],
                            'f': [], 'p': [], 'work': 0})
        return {'id': 'control', 'started': True, 'reason': 'done', 'ok': True, 'dur': 20,
                'maxDur': 30, 'samples': samples, 'objects': [{'name': 'hammer', 'origin': 'door',
                'events': [{'event': 'carry', 't': 14}, {'event': 'return', 't': 32}]}],
                'ledgerDelta': 0, 'errors': [], 'pageErrors': [], 'violations': []}

    def test_positive_proxy_not_animation_certification(self):
        result = assess(self.fixture(), ['hammer'])
        self.assertEqual(result['completion'], 'pass')
        self.assertEqual(result['props'], 'supported')
        self.assertEqual(result['dwell'], 'supported')
        self.assertEqual(result['ending'], 'supported-proxy')
        self.assertEqual(result['animation'], 'unverified')

    def test_completed_but_no_animation_or_action(self):
        trace = self.fixture()
        for s in trace['samples']:
            s['a'][0][4] = 'idle'
        result = assess(trace, ['hammer'])
        self.assertEqual(result['completion'], 'pass')
        self.assertEqual(result['animation'], 'unverified')
        self.assertEqual(result['action'], 'unverified')
        self.assertEqual(result['dwell'], 'gap')

    def test_completed_but_missing_required_prop(self):
        trace = self.fixture()
        trace['objects'] = []
        result = assess(trace, ['hammer'])
        self.assertEqual(result['completion'], 'pass')
        self.assertEqual(result['missing_required_props'], ['hammer'])
        self.assertEqual(result['props'], 'gap')

    def test_completed_but_short_dwell(self):
        trace = self.fixture()
        for s in trace['samples']:
            s['a'][0][4] = 'hammer' if 2 <= s['t'] <= 2.5 else 'idle'
        result = assess(trace, ['hammer'])
        self.assertEqual(result['completion'], 'pass')
        self.assertEqual(result['dwell'], 'gap')

    def test_cleanup_is_not_ending(self):
        trace = self.fixture()
        trace['objects'][0]['events'][-1]['event'] = 'remove'
        for s in trace['samples']:
            if s['a'][0][4] == 'cheer':
                s['a'][0][4] = 'idle'
        result = assess(trace, ['hammer'])
        self.assertEqual(result['completion'], 'pass')
        self.assertEqual(result['ending'], 'unverified')

    def test_absolute_event_clock_does_not_fake_late_resolution(self):
        trace = self.fixture()
        # World t=15 is scenario t=2, not a late return at scenario t=15.
        trace['objects'][0]['events'][-1]['t'] = 15
        for s in trace['samples']:
            if s['a'][0][4] == 'cheer':
                s['a'][0][4] = 'idle'
        self.assertEqual(assess(trace, ['hammer'])['ending'], 'unverified')

    def test_disconnected_samples_do_not_fake_dwell(self):
        samples = [{'t': i * 5, 'a': []} for i in range(8)]
        self.assertEqual(longest(samples, lambda s: True), 0)

    def test_moving_pose_does_not_supply_standing_dwell(self):
        trace = self.fixture()
        for s in trace['samples']:
            s['a'][0][1] = s['t'] * 2
        self.assertEqual(assess(trace, [])['dwell'], 'gap')

    def test_recover_manifest_tools_are_conditional(self):
        trace = self.fixture()
        trace['id'] = 'recover'
        result = assess(trace, ['hammer', 'hand_saw'])
        self.assertEqual(result['props'], 'conditional-supported')
        self.assertEqual(result['missing_required_props'], [])
        self.assertEqual(result['unexercised_tool_alternatives'], ['hand_saw'])

    def test_post_release_action_cannot_supply_dwell(self):
        trace = self.fixture()
        for s in trace['samples']:
            s['a'][0][8] = 'ordinary-errand'
        self.assertEqual(assess(trace, [])['dwell'], 'gap')

    def test_runtime_error_fails_completion(self):
        trace = self.fixture()
        trace['pageErrors'] = ['negative-control']
        self.assertEqual(assess(trace, [])['completion'], 'fail')

    def test_real_kickabout_trace_prop_removal(self):
        path = Path('/home/mm/.cache/mw-work/scenario-audit/lanes/neon/work/kickabout/trace.json')
        original = json.loads(path.read_text())
        changed = copy.deepcopy(original)
        changed['objects'] = [o for o in changed['objects'] if o['name'] != 'football']
        self.assertEqual(assess(original, ['football'])['props'], 'supported')
        result = assess(changed, ['football'])
        self.assertEqual(result['completion'], 'pass')
        self.assertEqual(result['props'], 'gap')


if __name__ == '__main__':
    unittest.main(verbosity=2)
