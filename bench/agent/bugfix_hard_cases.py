"""Synthetic multi-file bugfix cases and host-owned reference patches."""
import json


def compact(value):
    return json.dumps(value, separators=(',', ':'))


def fixture(name, prompt, app, module_name, module, symptom, probes, fixed_app, fixed_module):
    return dict(id=name, prompt=prompt, source=app, extra_files=((module_name, module),),
                before=compact(symptom), steps=tuple((tuple(map(compact, args)), compact(expected))
                                                     for args, expected in probes),
                reference={'app.py': fixed_app, module_name: fixed_module})


BOOKINGS = '''
import json
import sys

from capacity import fits


def run(events):
    reservations = {}
    outcomes = []
    for action, name, *values in events:
        if action == "cancel":
            reservations.pop(name, None)
            outcomes.append("cancelled")
            continue
        if action == "book" and name in reservations:
            outcomes.append("duplicate")
            continue
        if action == "move" and name not in reservations:
            outcomes.append("missing")
            continue
        start, end, units = values
        if action == "move":
            reservations.pop(name)
        if not fits(reservations.values(), start, end, units):
            outcomes.append("capacity")
            continue
        reservations[name] = (start, end, units)
        outcomes.append("accepted")
    return [outcomes, sorted((name, *reservation) for name, reservation in reservations.items())]


print(json.dumps(run(json.loads(sys.argv[1])), separators=(",", ":")))
'''.lstrip()

CAPACITY = '''
def fits(reservations, start, end, units):
    used = sum(count for left, right, count in reservations if left <= end and right >= start)
    return used + units <= 4
'''.lstrip()

BOOKING_CASE = fixture(
    'booking-capacity',
    'Repair the shared kitchen booking CLI. A rejected move makes an existing booking vanish. '
    'The capacity message also shows up when staggered bookings never exceed capacity at any instant. '
    'Capacity is four seats at every instant. Reservations occupy half-open integer intervals [start, end). '
    'A move must test the replacement without counting the old booking, and must retain the old booking if rejected. '
    'An existing identifier makes a book request a duplicate. A missing identifier makes a move missing. '
    'Cancel is idempotent. Inputs may span a billion time units. Preserve the CLI arguments and output shape.',
    BOOKINGS, 'capacity.py', CAPACITY,
    [['accepted', 'accepted', 'capacity'], [['b', 5, 10, 4]]],
    [
        (([['book', 'a', 0, 4, 2], ['book', 'b', 5, 10, 4], ['move', 'a', 6, 8, 1]],),
         [['accepted', 'accepted', 'capacity'], [['a', 0, 4, 2], ['b', 5, 10, 4]]]),
        (([['book', 'a', 0, 5, 2], ['book', 'b', 5, 10, 2], ['book', 'c', 0, 10, 2]],),
         [['accepted', 'accepted', 'accepted'], [['a', 0, 5, 2], ['b', 5, 10, 2], ['c', 0, 10, 2]]]),
        (([['book', 'a', 0, 1000000000, 2], ['book', 'b', 5, 12, 1], ['move', 'a', 4, 9, 3],
           ['book', 'c', 7, 8, 1], ['cancel', 'b'], ['book', 'c', 7, 8, 1]],),
         [['accepted', 'accepted', 'accepted', 'capacity', 'cancelled', 'accepted'], [['a', 4, 9, 3], ['c', 7, 8, 1]]]),
        (([['move', 'a', 0, 2, 4], ['book', 'b', 2, 3, 4], ['book', 'c', 0, 2, 4],
           ['book', 'b', 9, 10, 1], ['move', 'b', 0, 1, 2], ['cancel', 'missing']],),
         [['missing', 'accepted', 'accepted', 'duplicate', 'capacity', 'cancelled'],
          [['b', 2, 3, 4], ['c', 0, 2, 4]]]),
    ],
    BOOKINGS.replace('        if action == "move":\n            reservations.pop(name)\n'
                     '        if not fits(reservations.values(), start, end, units):',
                     '        others = (slot for key, slot in reservations.items() if key != name)\n'
                     '        if not fits(others, start, end, units):'),
    '''
def fits(reservations, start, end, units):
    events = {start: units, end: -units}
    for left, right, count in reservations:
        left, right = max(left, start), min(right, end)
        if left < right:
            events[left] = events.get(left, 0) + count
            events[right] = events.get(right, 0) - count
    used = 0
    for point in sorted(events):
        used += events[point]
        if used > 4:
            return False
    return True
'''.lstrip(),
)

REFUNDS = '''
import json
import sys

from allocation import net_totals


def run(items, coupon, requests):
    units = {name: count for name, count, _, _ in items}
    charges = net_totals(items, coupon)
    remaining = units.copy()
    refunds = []
    for name, requested in requests:
        quantity = min(remaining[name], requested)
        refunds.append((charges[name] // units[name]) * quantity)
        remaining[name] -= quantity
    return [sum(charges.values()), refunds, sorted(remaining.items())]


print(json.dumps(run(*(json.loads(arg) for arg in sys.argv[1:])), separators=(",", ":")))
'''.lstrip()

ALLOCATION = '''
def net_totals(items, coupon):
    charges = {name: count * price for name, count, price, _ in items}
    total = sum(charges.values())
    for name, _, _, eligible in items:
        if eligible:
            charges[name] -= (coupon * charges[name]) // total
    return charges
'''.lstrip()

REFUND_CASE = fixture(
    'refund-rounding',
    'Repair checkout and partial refunds in two modules. A customer reported a two-cent refund on the second unit after adding '
    'an unrelated ineligible item. The checkout total and later refunds must both be correct. Each input line is '
    '[SKU, quantity, unit cents, eligible for coupon] with unique SKUs and positive quantities and unit prices. '
    'Cap the coupon at the eligible subtotal. Allocate it in whole cents proportional to the eligible line subtotals. '
    'Allocate leftover cents in descending order of the exact fractional remainders, with ties in input order. '
    'For each line distribute its net cents among its units, assigning the extra cent to each of the first remainder '
    'units. A refund consumes the next unrefunded units in that order and is capped at the quantity remaining. '
    'Preserve the CLI arguments and output shape.',
    REFUNDS, 'allocation.py', ALLOCATION,
    [17, [2, 2, 2], [['a', 0], ['b', 1]]],
    [
        (([['a', 3, 2, True], ['b', 1, 11, False]], 2, [['a', 1], ['a', 1], ['a', 1]]),
         [15, [2, 1, 1], [['a', 0], ['b', 1]]]),
        (([['z', 1, 3, True], ['a', 1, 3, True], ['b', 1, 3, True]], 2,
          [['z', 1], ['a', 1], ['b', 1], ['z', 1]]),
         [7, [2, 2, 3, 0], [['a', 0], ['b', 0], ['z', 0]]]),
        (([['a', 4, 3, True], ['b', 2, 3, True], ['c', 1, 7, False]], 5,
          [['a', 1], ['a', 3], ['b', 9], ['c', 1]]),
         [20, [3, 6, 4, 7], [['a', 0], ['b', 0], ['c', 0]]]),
        (([['b', 1, 1, True], ['a', 2, 2, False]], 99, [['a', 1], ['b', 1], ['a', 4]]),
         [4, [2, 0, 2], [['a', 0], ['b', 0]]]),
        (([['a', 3, 5, False]], 17, [['a', 1], ['a', 1]]),
         [15, [5, 5], [['a', 1]]]),
        (([['a', 3, 5, True]], 2, [['a', 1], ['a', 1], ['a', 1]]),
         [13, [5, 4, 4], [['a', 0]]]),
    ],
    REFUNDS.replace('        refunds.append((charges[name] // units[name]) * quantity)',
                    '        base, remainder = divmod(charges[name], units[name])\n'
                    '        consumed = units[name] - remaining[name]\n'
                    '        refunds.append(base * quantity + max(0, min(quantity, remainder - consumed)))'),
    '''
def net_totals(items, coupon):
    charges = {name: count * price for name, count, price, _ in items}
    eligible_names = [name for name, _, _, eligible in items if eligible]
    total = sum(charges[name] for name in eligible_names)
    if total == 0:
        return charges
    coupon = min(coupon, total)
    allocations = {name: divmod(coupon * charges[name], total) for name in eligible_names}
    leftover = coupon - sum(cents for cents, _ in allocations.values())
    order = sorted(eligible_names, key=lambda name: -allocations[name][1])
    for name in eligible_names:
        charges[name] -= allocations[name][0]
    for name in order[:leftover]:
        charges[name] -= 1
    return charges
'''.lstrip(),
)

STOCK = '''
import json
import sys

from lots import available, plan


def run(lots, events):
    lots = {name: [expiry, count] for name, expiry, count in lots}
    sales, returned, outcomes = {}, set(), []
    now = 0
    for now, action, name, *args in events:
        if action == "return":
            if name not in sales or name in returned:
                outcomes.append("missing")
                continue
            for lot, quantity in sales[name]:
                lots[lot][1] += quantity
            outcomes.append("returned")
            continue
        if name in sales:
            outcomes.append("duplicate")
            continue
        allocation = plan(lots, now, args[0])
        if allocation is None:
            outcomes.append("insufficient")
            continue
        for lot, quantity in allocation:
            lots[lot][1] -= quantity
        sales[name] = allocation
        outcomes.append(allocation)
    return [outcomes, [[name, count] for name, _, count in available(lots, now)]]


print(json.dumps(run(*(json.loads(arg) for arg in sys.argv[1:])), separators=(",", ":")))
'''.lstrip()

LOTS = '''
def available(lots, now):
    entries = [(name, expiry, count) for name, (expiry, count) in lots.items() if now <= expiry and count > 0]
    return sorted(entries, key=lambda entry: entry[0])


def plan(lots, now, requested):
    allocation = []
    for name, _, stock in available(lots, now):
        taken = min(requested, stock)
        allocation.append([name, taken])
        requested -= taken
        if not requested:
            return allocation
    return None
'''.lstrip()

STOCK_CASE = fixture(
    'expiring-inventory',
    'Repair the lot checkout CLI. The operator suspects a display-only inventory error after refunding a sale twice. '
    'The API actually allocates stock and returns it. An expiry is exclusive: a lot cannot be used at its expiry '
    'timestamp or later. Allocate from earliest expiry first, then lexicographically by lot ID on ties. A sale '
    'must fill its full request or leave all stocks untouched. A filled sale ID is idempotent, including after a '
    'return. An unsuccessful sale ID can be retried. A return may occur once for each filled ID and restores its '
    'allocation to the original lots, even when expired lots then remain unavailable. Events are in chronological '
    'order. Sort the final available rows by expiry then lot ID, and preserve the CLI arguments and output shape.',
    STOCK, 'lots.py', LOTS,
    [[[['a', 2]], 'returned', 'returned'], [['a', 6], ['z', 2]]],
    [
        (([['a', 7, 4], ['z', 3, 2]], [[0, 'sale', 's', 2], [3, 'return', 's'], [3, 'return', 's']]),
         [[[['z', 2]], 'returned', 'missing'], [['a', 4]]]),
        (([['z', 4, 2], ['b', 4, 3], ['a', 8, 2]],
          [[0, 'sale', 's', 6], [1, 'sale', 'x', 2], [4, 'return', 's'], [4, 'sale', 'x', 2]]),
         [[[['b', 3], ['z', 2], ['a', 1]], 'insufficient', 'returned', [['a', 2]]], []]),
        (([['a', 4, 2], ['z', 8, 2]],
          [[0, 'sale', 's', 3], [1, 'sale', 's', 3], [2, 'return', 's'], [2, 'sale', 's', 1], [8, 'sale', 'x', 1]]),
         [[[['a', 2], ['z', 1]], 'duplicate', 'returned', 'duplicate', 'insufficient'], []]),
        (([['z', 4, 2], ['a', 4, 2], ['c', 9, 2]], [[0, 'sale', 's', 1], [1, 'return', 'absent']]),
         [[[['a', 1]], 'missing'], [['a', 1], ['z', 2], ['c', 2]]]),
    ],
    STOCK.replace('            outcomes.append("returned")', '            returned.add(name)\n            outcomes.append("returned")'),
    LOTS.replace('now <= expiry', 'now < expiry').replace('key=lambda entry: entry[0]', 'key=lambda entry: (entry[1], entry[0])'),
)

FIXTURES = (BOOKING_CASE, REFUND_CASE, STOCK_CASE)
