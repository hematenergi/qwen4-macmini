import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from repro_replay import CheckResult, Comparison, SourceSnapshot, changed_lines, record_baseline, run_check, take_snapshot, verify_replay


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
        self.symptom = Comparison(100, 90)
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
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.repair_with_new_file()

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Verified')
        self.assertEqual(result['reason'], 'baseline_failure_replayed')
        self.assertEqual(result['baseline']['outcome'], 'assertion_failed')
        self.assertEqual(result['final']['outcome'], 'passed')
        self.assertIn(('pricing.py', 2), result['final']['executed_changes'])
        self.assertEqual([row['signature'] for row in result['replay']], [result['baseline']['signature']] * 2)
        self.assertTrue((self.source / 'pricing.py').is_file())

    def test_always_green_check_is_rejected_before_replay(self):
        self.check.write_text('def check():\n    assert True\n')
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.repair_with_new_file()

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'baseline_check_passed')

    def test_changes_to_frozen_check_are_rejected(self):
        before = record_baseline(self.source, self.check, symptom=self.symptom)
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
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.repair_with_new_file()

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'baseline_check_error')

    def test_stable_but_different_assertion_is_rejected(self):
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text('def price():\n    return 110\n')
        wrong = run_check(take_snapshot(self.source), before.check)
        self.assertEqual(wrong.outcome, 'assertion_failed')
        self.assertNotEqual(wrong.signature, before.result.signature)
        self.repair_with_new_file()

        with patch('repro_replay.run_check', side_effect=[CheckResult('passed', 0.01, executed_changes=(('pricing.py', 1),)), wrong, wrong]):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'replay_signature_mismatch')

    def test_replay_import_error_is_rejected(self):
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text('from missing_module import price\n')
        error = run_check(take_snapshot(self.source), before.check)
        self.assertEqual(error.outcome, 'check_error')
        self.repair_with_new_file()

        with patch('repro_replay.run_check', side_effect=[CheckResult('passed', 0.01, executed_changes=(('pricing.py', 1),)), error, error]):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'replay_check_error')

    def test_inconsistent_replay_is_rejected(self):
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.repair_with_new_file()

        with patch('repro_replay.run_check', side_effect=[
            CheckResult('passed', 0.01, executed_changes=(('pricing.py', 1),)), before.result, CheckResult('passed', 0.01, executed_changes=(('pricing.py', 1),)),
        ]):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'replay_unstable')

    def test_replay_uses_baseline_even_if_original_source_path_is_edited(self):
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text('def price():\n    return 90\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Verified')
        self.assertNotEqual(result['baseline_source'], result['final_source'])
        self.assertEqual(result['replay_source'], result['baseline_source'])

    def test_edit_after_the_final_check_invalidates_the_evidence(self):
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.repair_with_new_file()
        outcomes = iter((CheckResult('passed', 0.01, executed_changes=(('pricing.py', 1),)), before.result, before.result))

        def change_workspace(*_, **__):
            self.app.write_text('def price():\n    return 100\n')
            return next(outcomes)

        with patch('repro_replay.run_check', side_effect=change_workspace):
            result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'source_changed')

    def test_source_spelling_check_fails_even_with_the_expected_symptom(self):
        self.check.write_text(
            'from pathlib import Path\n'
            'def check():\n'
            '    observed = 100 if "def price()" in Path("app.py").read_text() else 90\n'
            '    assert observed == 90\n'
        )
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text('def wrong_name():\n    return 100\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'changed_line_not_observed')
        self.assertTrue(result['baseline']['symptom_matched'])
        self.assertEqual(result['final']['outcome'], 'passed')
        self.assertEqual(result['final']['executed_changes'], ())

    def test_an_executed_change_cannot_rescue_an_unrelated_baseline_failure(self):
        self.check.write_text(self.check.read_text().replace(
            '    from app import price', '    print("discounted item disappears")\n    from app import price',
        ))
        before = record_baseline(self.source, self.check, symptom=Comparison("discounted item disappears", "discounted item appears"))
        self.repair_with_new_file()

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'baseline_symptom_mismatch')
        self.assertFalse(result['baseline']['symptom_matched'])

    def test_requires_trusted_operands(self):
        with self.assertRaises(ValueError):
            record_baseline(self.source, self.check, symptom=None)

    def test_deletion_only_fix_has_no_post_edit_line_to_trace(self):
        self.app.write_text('def price():\n    return 100\n    return 90\n')
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text('def price():\n    return 90\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'no_executable_change')

    def test_non_python_file_is_outside_the_prototype(self):
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        (self.source / 'rates.json').write_text('{"discount": 10}\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'input_unavailable')

    def test_cosmetic_changes_do_not_supply_execution_evidence(self):
        self.app.write_text('def price():\n    "Old description."\n    return 100  # old\n')
        self.check.write_text(
            'from pathlib import Path\n'
            'def check():\n'
            '    from app import price\n'
            '    price()\n'
            '    observed = 90 if "# new" in Path("app.py").read_text() else 100\n'
            '    assert observed == 90\n'
        )
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text('def price():\n    "New description."\n\n    return 100  # new\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'no_executable_change')

    def test_inline_docstring_after_a_non_ascii_identifier_is_ignored(self):
        before = SourceSnapshot((('app.py', 'def café(): return 7\n'.encode()),))
        after = SourceSnapshot((('app.py', 'def café(): "Short description."; return 7\n'.encode()),))

        self.assertEqual(changed_lines(before, after), {})

    def test_subprocess_execution_is_not_observed_in_the_parent_trace(self):
        self.check.write_text(
            'import subprocess, sys\n'
            'def check():\n'
            '    result = subprocess.run([sys.executable, "-S", "-B", "-c", '
            '"from app import price; print(price())"], capture_output=True, text=True, check=True)\n'
            '    observed = int(result.stdout)\n'
            '    assert observed == 90, f"expected 90, observed {observed}"\n'
        )
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text('def price():\n    return 90\n')

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'subprocess_execution')

    def test_running_an_unchanged_line_in_a_changed_file_is_insufficient(self):
        self.app.write_text(self.app.read_text() + '\ndef smoke():\n    return 100\n')
        self.check.write_text(
            'from pathlib import Path\n'
            'def check():\n'
            '    from app import smoke\n'
            '    smoke()\n'
            '    observed = 90 if "return 90" in Path("app.py").read_text() else 100\n'
            '    assert observed == 90\n'
        )
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text(self.app.read_text().replace('def price():\n    return 100', 'def price():\n    return 90'))

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'changed_line_not_observed')
        self.assertEqual(result['changed_line_count'], 1)

    def test_custom_message_cannot_replace_unrelated_comparison_operands(self):
        self.app.write_text('VERSION = 1\n' + self.app.read_text())
        self.check.write_text(
            'def check():\n'
            '    from app import VERSION\n'
            '    assert VERSION == 2, "expected 90, observed 100"\n'
        )
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text(self.app.read_text().replace('VERSION = 1', 'VERSION = 2'))

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Not verified')
        self.assertEqual(result['reason'], 'baseline_symptom_mismatch')

    def test_unsupported_assertion_does_not_supply_a_checked_verdict(self):
        self.check.write_text('def check():\n    assert False, "expected 90, observed 100"\n')
        before = record_baseline(self.source, self.check, symptom=self.symptom)

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Unchecked')
        self.assertEqual(result['reason'], 'baseline_assertion_unsupported')

    def test_an_unrelated_executed_change_can_still_satisfy_all_three_signals(self):
        self.app.write_text('VERSION = 1\n' + self.app.read_text())
        self.check.write_text(
            'def check():\n'
            '    from app import VERSION\n'
            '    observed = 100 if VERSION == 1 else 90\n'
            '    assert observed == 90\n'
        )
        before = record_baseline(self.source, self.check, symptom=self.symptom)
        self.app.write_text(self.app.read_text().replace('VERSION = 1', 'VERSION = 2'))

        result = verify_replay(before, self.source, self.check)

        self.assertEqual(result['status'], 'Verified')
        self.assertIn(('app.py', 1), result['final']['executed_changes'])


if __name__ == '__main__':
    unittest.main()
