"""Six synthetic coding tasks. Only the host grader gets the reference solutions."""
import json

from tasks import py, wr

T = []


def add_task(name, specification, cases, reference):
    def check(folder, _answer):
        return py(folder, 'from solution import solve\n'
                  f'for i, (data, expected) in enumerate({cases!r}, 1):\n'
                  '    result = solve(data)\n'
                  '    assert result == expected, f"cases {i}: {result!r} != {expected!r}"\n')

    def ref(folder):
        wr(folder, 'solution.py', reference)

    example, example_output = cases[0]
    spec = (specification + '\n\nExample input: ' + json.dumps(example, ensure_ascii=False)
            + '\nExample output: ' + json.dumps(example_output, ensure_ascii=False) + '\n')
    T.append(dict(id=name, cat='coding', files={'README.md': spec}, check=check, ref=ref,
                  prompt='Read README.md and implement solve(data) in solution.py. '
                         'Use the Python standard library and run local checks.'))


add_task('sliding-quota', '''
Input is an object with limit (the number of allowed requests), window (a positive number of seconds), and event (pairs of [second, account] in arrival order, with nondecreasing times). Track a sliding window per account. Before deciding, discard accepted requests at times less than or equal to the current second minus the window. Accept and record a request when its account has a free slot. Denied requests use no slots. Process ties in arrival order. Return one Boolean per event. A limit of zero rejects everything.
''', [
    ({'limit': 2, 'window': 5, 'event': [[0, 'a'], [0, 'b'], [2, 'a'], [3, 'a'], [5, 'a']]},
     [True, True, True, False, True]),
    ({'limit': 1, 'window': 2, 'event': [[2, 'a'], [3, 'a'], [4, 'a'], [4, 'b'], [4, 'b']]},
     [True, False, True, True, False]),
    ({'limit': 0, 'window': 2, 'event': [[0, 'x'], [5, 'x']]}, [False, False]),
    ({'limit': 2, 'window': 1, 'event': []}, []),
], '''
from collections import defaultdict, deque

def solve(data):
    queues = defaultdict(deque)
    result = []
    for timestamp, account in data['event']:
        q = queues[account]
        while q and q[0] <= timestamp - data['window']:
            q.popleft()
        accepted = len(q) < data['limit']
        if accepted:
            q.append(timestamp)
        result.append(accepted)
    return result
''')

add_task('stage-order', '''
Input maps stage names to lists of prerequisite names. Every prerequisite appears as a key. Deduplicate prerequisites. At each step, choose the first ready stage in Python string order and then recompute readiness. Return {"order": [...], "blocked": [...]} where blocked includes all stages unable to run, including those that depend on cycles, sorted by name.
''', [
    ({'b-print': ['d-format', 'd-format'], 'd-format': ['a-read'], 'a-read': [], 'c-send': ['b-print'], 'z': []},
     {'order': ['a-read', 'd-format', 'b-print', 'c-send', 'z'], 'blocked': []}),
    ({'a': ['b'], 'b': ['a'], 'c': ['a'], 'd': [], 'e': ['e']},
     {'order': ['d'], 'blocked': ['a', 'b', 'c', 'e']}),
    ({'ab': ['z'], 'aa': [], 'z': [], 'zz': ['aa']},
     {'order': ['aa', 'z', 'ab', 'zz'], 'blocked': []}),
    ({}, {'order': [], 'blocked': []}),
], '''
def solve(data):
    remaining = {name: set(prerequisites) for name, prerequisites in data.items()}
    order = []
    while True:
        ready = min((name for name, prerequisites in remaining.items() if not prerequisites), default=None)
        if ready is None:
            return {'order': order, 'blocked': sorted(remaining)}
        order.append(ready)
        del remaining[ready]
        for prerequisites in remaining.values():
            prerequisites.discard(ready)
''')

add_task('opening-hours', '''
Input contains openings and closures, each a list of half-open integer intervals [start, end) with start at most end. Coalesce touching or overlapping openings, then subtract the union of closures. Discard empty intervals. Return the maximal remaining intervals sorted by start. Times can be negative or very large. Avoid iteration across individual time units.
''', [
    ({'openings': [[6, 10], [1, 6], [15, 20]], 'closures': [[0, 2], [4, 8], [17, 18]]},
     [[2, 4], [8, 10], [15, 17], [18, 20]]),
    ({'openings': [[-5, 0], [-2, 10**12], [12, 12]], 'closures': [[-5, -5], [-2, 0], [0, 1], [8, 10**13]]},
     [[-5, -2], [1, 8]]),
    ({'openings': [[0, 5], [8, 10]], 'closures': [[-1, 12], [0, 5]]}, []),
    ({'openings': [], 'closures': [[0, 1]]}, []),
], '''
from collections import defaultdict

def solve(data):
    changes = defaultdict(lambda: [0, 0])
    for i, name in enumerate(('openings', 'closures')):
        for start, end in data[name]:
            changes[start][i] += 1
            changes[end][i] -= 1
    result = []
    openings = closures = 0
    for timestamp in sorted(changes):
        before = openings > 0 and closures == 0
        db, dt = changes[timestamp]
        openings, closures = openings + db, closures + dt
        after = openings > 0 and closures == 0
        if after and not before:
            start = timestamp
        if before and not after:
            result.append([start, timestamp])
    return result
''')

add_task('bundle-inventory', '''
Input contains unit = {code: starting stock}, bundle = {code: {unit code: quantity per bundle}}, and order = a list of [id, code, positive quantity]. Process each ID once, even when its first attempt fails. Order codes may name a unit, a bundle, or neither. Unit and bundle codes are disjoint. Fulfill an order entirely or leave stock unchanged. Return {"stock": {...}, "rejected": [failed IDs in arrival order]}.
''', [
    ({'unit': {'x': 4, 'y': 3}, 'bundle': {'p': {'x': 2, 'y': 1}},
      'order': [['a', 'p', 3], ['b', 'p', 2], ['a', 'y', 1], ['c', 'y', 1]]},
     {'stock': {'x': 0, 'y': 0}, 'rejected': ['a']}),
    ({'unit': {'x': 2, 'y': 0}, 'bundle': {'p': {'x': 1, 'y': 1}},
      'order': [['a', 'z', 1], ['b', 'p', 1], ['c', 'x', 2], ['c', 'x', 1]]},
     {'stock': {'x': 0, 'y': 0}, 'rejected': ['a', 'b']}),
    ({'unit': {}, 'bundle': {}, 'order': []}, {'stock': {}, 'rejected': []}),
], '''
def solve(data):
    stock = dict(data['unit'])
    rejected, seen = [], set()
    for id_, code, quantity in data['order']:
        if id_ in seen:
            continue
        seen.add(id_)
        components = data['bundle'].get(code, {code: 1} if code in stock else None)
        if components is None or any(stock[u] < qty * quantity for u, qty in components.items()):
            rejected.append(id_)
            continue
        for u, qty in components.items():
            stock[u] -= qty * quantity
    return {'stock': stock, 'rejected': rejected}
''')

add_task('proportional-allocation', '''
Input contains total (a nonnegative integer number of cents) and weights ({name: nonnegative integer}). Allocate total proportionally using the largest-remainder method. Allocate the floored shares first, then one remaining cent at a time in descending order of fractional remainder, breaking ties lexically by name. Include participants with zero weight and allocate zero to them. If all weights are zero, divide equally among all names and break ties lexically. Return an empty object for no names. Use exact arithmetic.
''', [
    ({'total': 10, 'weights': {'c': 1, 'b': 1, 'a': 1, 'z': 0}}, {'a': 4, 'b': 3, 'c': 3, 'z': 0}),
    ({'total': 8, 'weights': {'a': 2, 'b': 4, 'c': 1}}, {'a': 2, 'b': 5, 'c': 1}),
    ({'total': 2, 'weights': {'z': 0, 'b': 0, 'a': 0}}, {'a': 1, 'b': 1, 'z': 0}),
    ({'total': 10**18 + 1, 'weights': {'a': 1, 'b': 1}}, {'a': 500000000000000001, 'b': 500000000000000000}),
    ({'total': 9, 'weights': {}}, {}),
], '''
def solve(data):
    weights = data['weights']
    if not weights:
        return {}
    denominator = sum(weights.values())
    if not denominator:
        weights = dict.fromkeys(weights, 1)
        denominator = len(weights)
    shares = {k: divmod(data['total'] * v, denominator) for k, v in weights.items()}
    result = {k: share for k, (share, _) in shares.items()}
    remaining = data['total'] - sum(result.values())
    for k in sorted(weights, key=lambda k: (-shares[k][1], k))[:remaining]:
        result[k] += 1
    return result
''')

add_task('three-way-notes', '''
Input contains base, left, and right. Each is a map of note names to strings or null. Left and right are complete snapshots. A missing key means deletion and differs from null. Merge changes relative to base. If one side changes, use that side. If both sides agree, use their shared state. For conflicting changes, retain the base state and record a conflict. Return {"merged": {...}, "conflicts": [sorted names]}. Preserve deletion semantics.
''', [
    ({'base': {'a': 'D', 'b': 'B'}, 'left': {'a': 'K', 'c': None}, 'right': {'a': 'R', 'b': 'B', 'c': None}},
     {'merged': {'a': 'D', 'c': None}, 'conflicts': ['a']}),
    ({'base': {'a': None, 'z': 'D'}, 'left': {'z': None, 'b': None}, 'right': {'a': 'X', 'b': 'Y'}},
     {'merged': {'a': None, 'z': 'D'}, 'conflicts': ['a', 'b', 'z']}),
    ({'base': {'x': 'X', 'y': 'Y'}, 'left': {'x': 'K', 'z': ''}, 'right': {'x': 'K', 'z': ''}},
     {'merged': {'x': 'K', 'z': ''}, 'conflicts': []}),
    ({'base': {}, 'left': {}, 'right': {}}, {'merged': {}, 'conflicts': []}),
], '''
def solve(data):
    base, left, right = (data[k] for k in ('base', 'left', 'right'))
    missing = object()
    merged, conflicts = {}, []
    for k in sorted(base.keys() | left.keys() | right.keys()):
        d, l, r = (s.get(k, missing) for s in (base, left, right))
        if l == r or r == d:
            v = l
        elif l == d:
            v = r
        else:
            v = d
            conflicts.append(k)
        if v is not missing:
            merged[k] = v
    return {'merged': merged, 'conflicts': conflicts}
''')
