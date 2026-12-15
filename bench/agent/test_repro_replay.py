import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from repro_replay import CheckResult, record_baseline, run_check, take_snapshot, verify_replay


class RegressionReplay(unittest.TestCase):
    def setUp(self):
        resources = tempfile.TemporaryDirectory()
        self.addCleanup(resources.cleanup)
        work = Path(resources.name)
        self.source = work / 'source'
        self.source.mkdir()
        self.app = self.source / 'app.py'
        self.app.write_text('def price():\n    return 100\n')
        self.check = work / 'reproduction.py'
        self.check.write_text(
            'def check():\n'
            '    from app import price\n'
            '    observed = price()\n'
            '    assert observed == 90, f"expected 90, observed {observed}"\n'
        )

    def repair_with_new_file(self):
        (self.source / 'pricing.py').write_text('def discounted_price():\n    return 90\n')
        self.app.write_text('from pricing import discounted_price as price\n')

    def test_replays_a_behavioral_check_after_a_fix_that_adds_a_file(self):
        before = record_baseline(self.source, self.check)
        self.repair_with_new_file()

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Verified')
        self.assertEqual(result['reason'], 'baseline_failure_replayed')
        self.assertEqual(result['baseline']['outcome'], 'assertion_failed')
        self.assertEqual(result['final']['outcome'], 'passed')
        self.assertEqual([row['signature'] for row in result['replay']], [result['baseline']['signature']] * 2)
        self.assertTrue((self.source / 'pricing.py').is_file())

    def test_always_green_check_is_rejected_before_replay(self):
        self.check.write_text('def check():\n    assert True\n')
        before = record_baseline(self.source, self.check)
        self.repair_with_new_file()

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'baseline_check_passed')

    def test_changes_to_frozen_check_are_rejected(self):
        before = record_baseline(self.source, self.check)
        self.repair_with_new_file()
        self.check.write_text('def check():\n    assert True\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'check_changed')

    def test_new_api_cannot_supply_baseline_evidence(self):
        self.check.write_text(
            'def check():\n'
            '    from pricing import discounted_price\n'
            '    assert discounted_price() == 90, "discount was wrong"\n'
        )
        before = record_baseline(self.source, self.check)
        self.repair_with_new_file()

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'baseline_check_error')

    def test_stable_but_different_assertion_is_rejected(self):
        before = record_baseline(self.source, self.check)
        self.app.write_text('def price():\n    return 110\n')
        wrong = run_check(take_snapshot(self.source), before.check)
        self.assertEqual(wrong.outcome, 'assertion_failed')
        self.assertNotEqual(wrong.signature, before.result.signature)
        self.repair_with_new_file()

        with patch('repro_replay.run_check', side_effect=[CheckResult('passed', 0.01), wrong, wrong]):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'replay_signature_mismatch')

    def test_replay_import_error_is_rejected(self):
        before = record_baseline(self.source, self.check)
        self.app.write_text('from missing_module import price\n')
        error = run_check(take_snapshot(self.source), before.check)
        self.assertEqual(error.outcome, 'check_error')
        self.repair_with_new_file()

        with patch('repro_replay.run_check', side_effect=[CheckResult('passed', 0.01), error, error]):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'replay_check_error')

    def test_inconsistent_replay_is_rejected(self):
        before = record_baseline(self.source, self.check)
        self.repair_with_new_file()

        with patch('repro_replay.run_check', side_effect=[
            CheckResult('passed', 0.01), before.result, CheckResult('passed', 0.01),
        ]):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'replay_unstable')

    def test_replay_uses_baseline_even_if_original_source_path_is_edited(self):
        before = record_baseline(self.source, self.check)
        self.app.write_text('def price():\n    return 90\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Verified')
        self.assertNotEqual(result['baseline_source'], result['final_source'])
        self.assertEqual(result['replay_source'], result['baseline_source'])

    def test_edit_after_the_final_check_invalidates_the_evidence(self):
        before = record_baseline(self.source, self.check)
        self.repair_with_new_file()
        outcomes = iter((CheckResult('passed', 0.01), before.result, before.result))

        def change_workspace(*_):
            self.app.write_text('def price():\n    return 100\n')
            return next(outcomes)

        with patch('repro_replay.run_check', side_effect=change_workspace):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'source_changed')

    def test_implementation_shaped_check_documents_the_causal_limit(self):
        self.check.write_text(
            'from pathlib import Path\n'
            'def check():\n'
            '    assert "def price()" not in Path("app.py").read_text(), "old function spelling remains"\n'
        )
        before = record_baseline(self.source, self.check)
        self.app.write_text('def wrong_name():\n    return 100\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Verified')
        self.assertEqual(result['reason'], 'baseline_failure_replayed')


if __name__ == '__main__':
    unittest.main()
