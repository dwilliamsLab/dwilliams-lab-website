import json, os, re
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
import yaml


def doi(row):
    for field in ('doi', 'id', 'link'):
        value = str(row.get(field) or '').strip().lower()
        value = re.sub(r'^(doi:\s*|https?://(dx\.)?doi\.org/)', '', value)
        if re.fullmatch(r'10\.\d{4,9}/\S+', value):
            return value


def load(name):
    rows = yaml.safe_load(Path(f'src/data/{name}.yaml').read_text())
    if not isinstance(rows, list) or not rows or not all(isinstance(r, dict) for r in rows):
        raise ValueError(f'Invalid {name} input')
    return rows


profile = Path('src/content/members/drake-williams.md').read_text().split('---', 2)[1]
orcid = yaml.safe_load(profile)['links']['orcid']
if not re.fullmatch(r'(\d{4}-){3}\d{3}[0-9X]', orcid):
    raise ValueError('Invalid PI ORCID')
local = load('citations')
known = Counter(filter(None, map(doi, local)))
if not known:
    raise ValueError('No local DOIs recognized')
excluded = {doi(r) for r in load('sources') if r.get('remove') is True and doi(r)}
works = []
expected = None
for page in range(1, 101):
    query = urlencode(dict(filter=f'author.orcid:{orcid}', per_page=100, page=page, select='id,doi,title,type,publication_date'))
    with urlopen('https://api.openalex.org/works?' + query, timeout=30) as response:
        data = json.load(response)
    count = data['meta']['count']
    if expected is None:
        expected = count
    if not count or count != expected or not data['results']:
        raise ValueError('Empty or inconsistent OpenAlex results')
    works.extend(data['results'])
    if len(works) >= expected:
        break
if len(works) != expected or len({w['id'] for w in works}) != expected:
    raise ValueError('Incomplete or repeated OpenAlex pages')
remote = Counter(filter(None, map(doi, works)))
if not known.keys() & remote.keys():
    raise ValueError('No DOI overlap; verify PI identity before review')
report = {
    'matched': sorted(known.keys() & remote.keys()),
    'local_only_keep': sorted(known.keys() - remote.keys()),
    'local_duplicates': sorted(k for k, n in known.items() if n > 1),
    'remote_duplicates': sorted(k for k, n in remote.items() if n > 1),
    'excluded': sorted(remote.keys() & excluded),
    'local_without_doi': [r.get('title') or r.get('id') for r in local if not doi(r)],
    'remote_without_doi': [w for w in works if not doi(w)],
    'review': [w for w in works if doi(w) and doi(w) not in known and doi(w) not in excluded],
}
Path('audit.json').write_text(json.dumps(dict(orcid=orcid, **report), indent=2, default=str))
summary = ['## Publication audit (read only)', f'ORCID: {orcid}', '']
summary.extend(f'- {label}: {len(rows)}' for label, rows in report.items())
text = chr(10).join(summary)
print(text)
if 'GITHUB_STEP_SUMMARY' in os.environ:
    Path(os.environ['GITHUB_STEP_SUMMARY']).write_text(text)
if any(report[k] for k in ('review', 'remote_without_doi', 'local_duplicates', 'remote_duplicates')):
    print('::notice::Review unmatched works or duplicates in the publication-audit artifact.')
