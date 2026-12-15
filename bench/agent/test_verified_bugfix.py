import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from bugfix_hard_cases import FIXTURES
from verified_bugfix import CASES, HARD_CASES, Case, Command, run, verify, verdict


class BugfixContract(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.TemporaryDirectory()
        self.addCleanup(self.workspace.cleanup)
        self.work = Path(self.workspace.name)
        self.case = CASES['ticket-discount']
        self.source = self.work / 'app.py'
        self.source.write_text(self.case.source)

    def fix(self):
        self.source.write_text(self.case.source.replace('total > 10000', 'total >= 10000'))

    def test_green_smoke_does_not_verify_the_wrong_behavior(self):
        def smoke_only(prompt, seconds):
            self.assertTrue(seconds > 0)
            return {'status': 'completed', 'tool_calls': {'bash': 1}}

        result = run(self.case, self.work, smoke_only, seconds=40)
        self.assertEqual(result['baseline']['status'], 'reproduced')
        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'acceptance_failed')
        self.assertEqual([row['retry_reason'] for row in result['attempts']], [None, 'acceptance_failed'])

    def test_failing_then_passing_same_check_verifies(self):
        def repair(prompt, seconds):
            self.fix()
            return {'status': 'completed'}

        result = run(self.case, self.work, repair, seconds=40)
        self.assertEqual(result['status'], 'Verified')
        self.assertEqual(result['baseline']['check_id'], result['acceptance']['check_id'])
        self.assertNotEqual(result['baseline']['revision'], result['acceptance']['revision'])
        self.assertEqual(result['acceptance']['revision'], result['final_revision'])
        self.assertEqual(len(result['attempts']), 1)

    def test_shell_edit_after_green_invalidates_result_even_if_syntax_still_passes(self):
        self.fix()
        green = verify(self.case, self.work, seconds=10)
        self.assertEqual(green['status'], 'passed')
        subprocess.run(['/bin/bash', '-c', 'cat > app.py'], cwd=self.work,
                       input=self.case.source, text=True, check=True)
        self.assertEqual(verdict(self.case, self.work, green)['reason'], 'workspace_changed')

    def test_missing_and_foreign_proof(self):
        self.fix()
        self.assertEqual(verdict(self.case, self.work, None)['reason'], 'evidence_missing')
        proof = verify(self.case, self.work, seconds=10)
        proof['check_id'] = 'unrelated-check'
        self.assertEqual(verdict(self.case, self.work, proof)['reason'], 'evidence_missing')

    def test_modified_acceptance_check_cannot_reuse_proof(self):
        self.fix()
        proof = verify(self.case, self.work, seconds=10)
        changed = Case(self.case.id, self.case.prompt, self.case.source, self.case.before,
                       (Command(('10000',), '10000'), *self.case.steps[1:]))
        self.assertEqual(verdict(changed, self.work, proof)['reason'], 'evidence_missing')

    def test_baseline_must_fail_for_the_reported_symptom(self):
        self.fix()
        agent = Mock()
        result = run(self.case, self.work, agent, seconds=40)
        self.assertEqual(result['reason'], 'baseline_not_reproduced')
        agent.assert_not_called()

    def test_agent_timeout_stops_without_retry(self):
        agent = Mock(return_value={'status': 'timeout'})
        result = run(self.case, self.work, agent, seconds=40)
        self.assertEqual(result['reason'], 'agent_timeout')
        self.assertEqual(result['status'], 'Not verified')
        agent.assert_called_once()

    def test_attempt_cap_is_applied_and_recorded(self):
        for budget, options, expected in ((120, {}, 65), (300, {'attempt_seconds': 180}, 180)):
            with self.subTest(budget=budget):
                agent = Mock(return_value={'status': 'timeout'})
                result = run(self.case, self.work, agent, seconds=budget, **options)
                self.assertEqual(agent.call_args.args[1], expected)
                self.assertEqual(result['attempts'][0]['limit_seconds'], expected)
                self.assertEqual(result['attempt_cap_seconds'], expected)
                self.assertEqual(result['budget_seconds'], budget)

    def test_changed_workspace_shape_drops_proof(self):
        self.fix()
        proof = verify(self.case, self.work, seconds=10)
        (self.work / 'extra.py').write_text('# unexpected file\n')
        self.assertEqual(verdict(self.case, self.work, proof)['reason'], 'workspace_changed')

    def test_retry_can_repair_a_missed_acceptance_check(self):
        prompts = []

        def repair(prompt, seconds):
            prompts.append(prompt)
            if len(prompts) == 2:
                self.fix()
            return {'status': 'completed'}

        result = run(self.case, self.work, repair, seconds=40)
        self.assertEqual(result['status'], 'Verified')
        self.assertEqual(result['attempts'][1]['retry_reason'], 'acceptance_failed')
        self.assertIn('10000', prompts[1])

    def test_wall_budget_reserves_time_for_the_verifier(self):
        agent = Mock()
        with patch('verified_bugfix.time.monotonic', side_effect=[10.0, 10.5, 10.6, 10.7]):
            result = run(self.case, self.work, agent, seconds=2)
        self.assertEqual(result['reason'], 'budget_exhausted')
        agent.assert_not_called()


class HardFixtureContract(unittest.TestCase):
    def test_each_hard_fixture_reproduces_and_needs_both_reference_changes(self):
        for fixture in FIXTURES:
            with self.subTest(case=fixture['id']), tempfile.TemporaryDirectory() as folder:
                work = Path(folder)
                case = HARD_CASES[fixture['id']]
                for name, content in case.files:
                    (work / name).write_text(content)
                before = verify(case, work, seconds=5, baseline=True)
                self.assertEqual(before['status'], 'reproduced')

                for name, original in case.files:
                    (work / name).write_text(fixture['reference'][name])
                    self.assertEqual(verify(case, work, seconds=5)['status'], 'failed')
                    (work / name).write_text(original)

                for name, content in fixture['reference'].items():
                    (work / name).write_text(content)
                self.assertEqual(verify(case, work, seconds=5)['status'], 'passed')


if __name__ == '__main__':
    unittest.main()
