"""
Builds src/data/sar_seed.json and scripts/sar_review.md from scripts/sar_source.pdf,
the NBA SAR template (UG, Tier I, August 2024). Only pages 8 to 54 are read, and no
table is reproduced. Also writes supabase/sar_seed.sql from the same nodes.

  pip install pdfplumber
  python scripts/build_sar_seed.py

In this PDF headings are black and the instruction text under a heading is blue
(#4472C4). An item's description is the run of blue lines directly after its heading.
"""
import json
import re
import sys
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / 'scripts' / 'sar_source.pdf'
OUT = ROOT / 'src' / 'data' / 'sar_seed.json'
REVIEW = ROOT / 'scripts' / 'sar_review.md'
SQL = ROOT / 'supabase' / 'sar_seed.sql'

SUMMARY_PAGE, FIRST_PAGE, LAST_PAGE = 8, 9, 54
BLUE = (0.267, 0.447, 0.769)

# What to attach for each leaf without an instruction text, from the table under its heading.
# At most 15 words. A new such leaf makes the script stop until it gets a line here.
# Changing a line also needs a migration: the live database is not re-seeded.
INFO = {
    '1.5': 'Matrix table: courses against program outcomes. Attach a sheet, PDF or screenshot.',
    '4.1': 'Calculated data table: enrolment ratio, three years. Attach a sheet, PDF or screenshot.',
    '4.2': 'Calculated data table: on-time success rate, three batches. Attach a sheet, PDF or screenshot.',
    '4.3': 'Calculated data table: first-year performance index, three years. Attach a sheet, PDF or screenshot.',
    '4.4': 'Calculated data table: second-year performance index, three years. Attach a sheet, PDF or screenshot.',
    '4.5': 'Calculated data table: third-year performance index, three years. Attach a sheet, PDF or screenshot.',
    '4.6': 'Calculated data table: placement, higher studies, entrepreneurship, three batches. Attach a sheet or PDF.',
    '5.2': 'Calculated data table: faculty qualification index, three years. Attach a sheet, PDF or screenshot.',
    '5.3': 'Calculated data table: required and available faculty by cadre. Attach a sheet, PDF or screenshot.',
    '5.5': 'Calculated data table: faculty retention ratio, three years. Attach a sheet, PDF or screenshot.',
}

CRITERION = re.compile(r'^Criterion (\d)\s*:\s*(.+)$')
# "1.1. Title", "4.4 Title", "8. 1. Title", "6.1.2.1. Title"
HEADING = re.compile(r'^(\d(?:\s*\.\s*\d{1,2}){1,3})\s*\.?\s+([A-Z].*)$')
MARKS = re.compile(r'^(.*?)\s*\((\d{1,4})\)$')


def is_blue(char):
    colour = char.get('non_stroking_color')
    return colour is not None and len(colour) == 3 and all(abs(a - b) < 0.03 for a, b in zip(colour, BLUE))


def lines_of(pdf):
    """(page, x0, text, blue) for every body line, without page headers, numbers and name blanks."""
    for number in range(FIRST_PAGE, LAST_PAGE + 1):
        for line in pdf.pages[number - 1].extract_text_lines(return_chars=True):
            text = line['text'].strip()
            chars = [c for c in line['chars'] if c['text'].strip()]
            if not chars or text == 'NATIONAL BOARD OF ACCREDITATION':
                continue
            if text.isdigit() and line['top'] > 540:  # page number
                continue
            if text.startswith(('Name of the Program:', 'Title of the Degree:')):
                continue
            yield number, line['x0'], text, sum(map(is_blue, chars)) * 2 > len(chars)


def summary_of(pdf):
    """The Criteria Summary table of page 8."""
    rows, group = [], None
    for row in pdf.pages[SUMMARY_PAGE - 1].extract_tables()[0]:
        cells = [' '.join(c.split()) for c in row if c and c.strip()]
        if len(cells) == 1 and cells[0].endswith('Level Criteria'):
            group = 'program' if cells[0].startswith('Program') else 'institution'
        elif len(cells) == 3 and cells[0].isdigit():
            rows.append({'criterion': int(cells[0]), 'name': cells[1], 'marks': int(cells[2]), 'group': group})
    return rows


def parse(lines):
    nodes, i, current = [], 0, None
    open_node = None  # the node still collecting its blue description
    while i < len(lines):
        page, x0, text, blue = lines[i]
        i += 1
        if blue:
            if open_node:
                open_node['description'].append(text)
            continue
        open_node = None
        if x0 >= 85:  # headings start at the left margin
            continue
        criterion = CRITERION.match(text)
        heading = None if criterion else HEADING.match(text)
        if heading:
            code = re.sub(r'\s', '', heading[1]).rstrip('.')
            if current is None or code.split('.')[0] != current:
                continue
        elif not criterion:
            continue
        title = criterion[2] if criterion else heading[2]
        # A wrapped heading goes on until its "(marks)".
        while not MARKS.match(title) and i < len(lines) and not lines[i][3] and len(title) < 250:
            title += ' ' + lines[i][2]
            i += 1
        found = MARKS.match(title)
        if not found:
            sys.exit(f'Page {page}: no "(marks)" for the heading "{text}"')
        if criterion:
            current = code = criterion[1]
        depth = code.count('.')
        node = {
            'code': code,
            'level': ('criterion', 'section', 'item', 'item')[depth],
            'parentCode': code.rsplit('.', 1)[0] if depth else None,
            'title': ' '.join(found[1].split()),
            'marks': int(found[2]),
            'description': [],
            'uploadable': False,
            'info': None,
            'order': len(nodes) + 1,
            'page': page,
        }
        nodes.append(node)
        open_node = node if depth else None

    parents = {n['parentCode'] for n in nodes}
    missing = []
    for node in nodes:
        node['description'] = ' '.join(node['description']) or None
        node['uploadable'] = node['code'] not in parents
        if node['uploadable'] and node['description'] is None:
            node['info'] = INFO.get(node['code'])
            if not node['info']:
                missing.append(node['code'])
    if missing:
        sys.exit(f'Add an info line to INFO for: {", ".join(missing)}')
    stale = sorted(set(INFO) - {n['code'] for n in nodes if n['info']})
    if stale:
        sys.exit(f'INFO has lines for items that no longer need one: {", ".join(stale)}')
    too_long = [code for code, line in INFO.items() if len(line.split()) > 15]
    if too_long:
        sys.exit(f'INFO lines over 15 words: {", ".join(too_long)}')
    return nodes


def validate(summary, nodes):
    """Text lines of the checks. Mismatches are reported, never fixed."""
    children = {}
    for n in nodes:
        children.setdefault(n['parentCode'], []).append(n)
    criteria = [n for n in nodes if n['level'] == 'criterion']
    by_code = {n['code']: n for n in nodes}
    codes = [n['code'] for n in nodes]

    a = [f'criterion {s["criterion"]}: page 8 says {s["marks"]}, heading says {by_code.get(str(s["criterion"]), {}).get("marks")}'
         for s in summary if by_code.get(str(s['criterion']), {}).get('marks') != s['marks']]
    total = sum(s['marks'] for s in summary)
    if len(summary) != 9 or len(criteria) != 9:
        a.append(f'expected 9 criteria, found {len(summary)} on page 8 and {len(criteria)} headings')
    if total != 1000:
        a.append(f'page 8 totals sum to {total}, not 1000')

    def sums(parents):
        return [f'{p["code"]}: marks {p["marks"]}, children sum to {sum(c["marks"] for c in children[p["code"]])}'
                for p in parents if p['code'] in children and p['marks'] != sum(c['marks'] for c in children[p['code']])]

    b = sums(criteria) + [f'criterion {c["code"]} has no sections' for c in criteria if c['code'] not in children]
    c = sums([n for n in nodes if n['level'] != 'criterion'])
    shape = [f'duplicate code {d}' for d in sorted({x for x in codes if codes.count(x) > 1})]
    shape += [f'{n["code"]} has no parent node' for n in nodes if n['parentCode'] and n['parentCode'] not in by_code]

    out = []
    for label, problems in (('(a) Criterion totals match page 8 and sum to 1000', a),
                            ('(b) Direct sections sum to each criterion', b),
                            ('(c) Numbered children sum to their section or item', c),
                            ('Codes are unique and every parent exists', shape)):
        out.append(f'{label}: {"OK" if not problems else "MISMATCH"}')
        out += [f'    - {p}' for p in problems]

    names = [f'criterion {s["criterion"]}: page 8 "{s["name"]}", heading "{by_code[str(s["criterion"])]["title"]}"'
             for s in summary if str(s['criterion']) in by_code and by_code[str(s['criterion'])]['title'].lower() != s['name'].lower()]
    out.append(f'Names printed differently on page 8 and in the heading (both kept as printed): {len(names)}')
    out += [f'    - {n}' for n in names]

    def count(rows):
        return (f'{sum(r["level"] == "section" for r in rows)} sections, {sum(r["level"] == "item" for r in rows)} items, '
                f'{sum(r["uploadable"] for r in rows)} uploadable, {sum(r["info"] is not None for r in rows)} of them with a hint line')

    out.append(f'(d) {len(criteria)} criteria, {count(nodes)}')
    out += [f'    - criterion {c["code"]}: {count([n for n in nodes if n["code"].startswith(c["code"] + ".")])}' for c in criteria]
    return out


def review(nodes, checks):
    out = ['# SAR seed review', '', 'Generated by `python scripts/build_sar_seed.py`. Do not edit by hand.', '',
           '## Validation', '', '```', *checks, '```', '', '## Nodes']
    for n in nodes:
        if n['level'] == 'criterion':
            out += ['', f'### Criterion {n["code"]}: {n["title"]} ({n["marks"]})', '',
                    '| Code | Title | Marks | Type | Hint line | Page |', '|---|---|---:|---|---|---:|']
            continue
        kind = 'UPLOAD' if n['uploadable'] else 'container'
        title = n['title'].replace('|', '\\|')
        out.append(f'| {n["code"]} | {title} | {n["marks"]} | {kind} | {n["info"] or ""} | {n["page"]} |')
    return '\n'.join(out) + '\n'


def literal(value):
    if value is None:
        return 'null'
    if isinstance(value, (bool, int)):
        return str(value).lower()
    return "'" + value.replace("'", "''") + "'"


def seed_sql(nodes):
    """supabase/sar_seed.sql: one statement, so parents and children go in together. Safe to run again."""
    columns = ['code', 'level', 'parent_code', 'criterion', 'title', 'marks', 'description', 'uploadable', 'info', 'sort_order', 'page']
    rows = [[n['code'], n['level'], n['parentCode'], int(n['code'].split('.')[0]), n['title'], n['marks'],
             n['description'], n['uploadable'], n['info'], n['order'], n['page']] for n in nodes]
    values = ',\n'.join('  (' + ', '.join(map(literal, row)) + ')' for row in rows)
    updates = ',\n'.join(f'  {c} = excluded.{c}' for c in columns[1:])
    return ('-- Generated by scripts/build_sar_seed.py. Do not edit by hand.\n'
            f'insert into public.sar_nodes ({", ".join(columns)}) values\n{values}\n'
            f'on conflict (code) do update set\n{updates};\n')


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    if not PDF.exists():
        sys.exit(f'{PDF} not found. Copy the SAR template there.')
    with pdfplumber.open(PDF) as pdf:
        summary = summary_of(pdf)
        nodes = parse(list(lines_of(pdf)))
    checks = validate(summary, nodes)
    OUT.write_text(json.dumps({'summary': summary, 'nodes': nodes}, indent=1, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    REVIEW.write_text(review(nodes, checks), encoding='utf-8', newline='\n')
    SQL.write_text(seed_sql(nodes), encoding='utf-8', newline='\n')
    print('\n'.join(checks))
    print('Wrote ' + ', '.join(str(f.relative_to(ROOT)) for f in (OUT, REVIEW, SQL)))


if __name__ == '__main__':
    main()
