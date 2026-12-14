import json
import unittest

from run import (
    PACKET, TRANSFER, WEB, grade, matches_value, matches_web_source, parse_answer, prompt,
    prompt_transfer, prompt_web, tool_passages,
)


class GraderTest(unittest.TestCase):
    def test_reference_and_missing_answer(self):
        reference = {
            case['id']: {
                claim: {'value': value, 'sources': sources}
                for claim, (value, sources) in case['answer_key'].items()
            }
            for case in PACKET
        }
        for scores in grade(PACKET, json.dumps(reference)).values():
            self.assertTrue(all(all(score.values()) for score in scores.values()))
        for answer in ('', '{}', '[1]', 'invalid'):
            for scores in grade(PACKET, answer).values():
                self.assertTrue(all(not any(score.values()) for score in scores.values()))

    def test_source_score_separate_from_value(self):
        answer = '{"ferry":{"rate":{"value":16,"sources":["A"]}}}'
        self.assertEqual(grade(PACKET, answer)['ferry']['rate'], {'value': True, 'sources': False})

    def test_one_fenced_json_object(self):
        fence = chr(96) * 3
        block = fence + 'json\n{"ferry":{}}\n' + fence
        self.assertEqual(parse_answer('Summary\n' + block), {'ferry': {}})
        self.assertEqual(parse_answer(block + '\n' + block), {})
        self.assertEqual(parse_answer('[{"ferry":{}}]'), {})

    def test_primary_source_identity(self):
        rfc = WEB[0]['answer_key']['proxy'][1]
        self.assertTrue(matches_web_source(['https://www.rfc-editor.org/rfc/rfc9110.html#part'], rfc))
        for url in ('https://rfc-editor.org.evil.test/rfc/rfc9110.html',
                    'https://rfc-editor.org@evil.test/rfc/rfc9110.html',
                    'https://rfc-editor.org/rfc/rfc9110.html/extra'):
            self.assertFalse(matches_web_source([url], rfc))
        wcag = WEB[2]['answer_key']['size'][1]
        for suffix in ('', '.html'):
            url = 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum' + suffix
            self.assertTrue(matches_web_source([url], wcag))

    def test_value_types(self):
        self.assertTrue(matches_value(36.0, 36))
        self.assertFalse(matches_value(True, 1))
        self.assertFalse(matches_value([True], [1]))

    def test_prompts_do_not_embed_answer_keys(self):
        self.assertNotIn('"answer_key"', prompt(PACKET))
        self.assertNotIn('"set":', prompt(PACKET))
        web = prompt_web(WEB)
        for domain in ('rfc-editor.org', 'peps.python.org', 'w3.org'):
            self.assertNotIn(domain, web)
        template = json.loads(web.splitlines()[-1])
        self.assertEqual(template['http']['proxy'], {'value': None, 'sources': []})
        self.assertEqual(sum(len(claims) for claims in template.values()), 6)

    def test_transfer_changes_only_evidence(self):
        web, supplied = (json.loads(prompt_transfer(TRANSFER, condition).split('\n\n', 1)[1])
                         for condition in (False, True))
        self.assertEqual(web['excerpts'], {})
        self.assertEqual(supplied.pop('excerpts'), {
            case['source']: case['excerpt'] for case in TRANSFER
        })
        self.assertEqual(web['official_pages'], sorted(case['source'] for case in TRANSFER))
        del web['excerpts']
        self.assertEqual(web, supplied)
        self.assertNotIn('answer_key', prompt_transfer(TRANSFER, True))

    def test_transfer_passage_requires_content_and_expected_url(self):
        case = TRANSFER[1]
        url, phrase = case['source'], case['passage']
        result = {'content': [{'type': 'text', 'text': phrase.replace(' 3.6', '\n  3.6')}]}
        event = {'toolName': 'open_page', 'result': result}
        self.assertEqual(tool_passages(TRANSFER, event, {'url': url}), {case['id']})
        self.assertFalse(tool_passages(TRANSFER, event, {'url': 'https://example.com'}))
        self.assertFalse(tool_passages(TRANSFER, {**event, 'isError': True}, {'url': url}))
        for result in ({}, {'content': [{'type': 'text', 'text': 'Term not found.'}]}):
            self.assertFalse(tool_passages(TRANSFER, {**event, 'result': result}, {'url': url}))

    def test_transfer_search_passage_stays_with_its_result(self):
        case = TRANSFER[1]
        url, phrase = case['source'], case['passage']
        event = {'toolName': 'search_web', 'result': {'content': [{
            'type': 'text', 'text': f'Title: Primary\nURL: {url}\nHighlights:\n{phrase}',
        }]}}
        self.assertEqual(tool_passages(TRANSFER, event, {}), {case['id']})
        event['result']['content'][0]['text'] = (
            f'Title: Primary\nURL: {url}\nHighlights:\nNo passage\n\n'
            f'Title: Secondary\nURL: https://example.com\nHighlights:\n{phrase}'
        )
        self.assertFalse(tool_passages(TRANSFER, event, {}))


if __name__ == '__main__':
    unittest.main()
