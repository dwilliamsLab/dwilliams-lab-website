"""Generate the Astro bibliography from curated sources and provider plugins."""
from collections import Counter
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory

from dotenv import load_dotenv
from util import cite_with_manubot, format_date, list_of_dicts, load_data, log, save_data

DATA = Path(__file__).resolve().parents[1] / 'src' / 'data'
OUTPUT = DATA / 'citations.yaml'


def records(path):
    rows = load_data(path)
    if not list_of_dicts(rows):
        raise ValueError(f'Expected a list of records in {path}')
    return rows


def sources():
    if not records(DATA / 'sources.yaml'):
        raise ValueError('Empty sources.yaml')
    merged = []
    by_id = {}
    for name in ('google-scholar', 'pubmed', 'orcid', 'sources'):
        for path in sorted(DATA.glob(f'{name}*.*')):
            if path.suffix not in ('.yaml', '.yml', '.json'):
                continue
            log(f'Reading {path.name}')
            plugin = import_module(f'plugins.{name}')
            for entry in records(path):
                rows = plugin.main(entry)
                if not list_of_dicts(rows):
                    raise ValueError(f'Invalid {name} output')
                for row in rows:
                    item = dict(row)
                    if name != 'sources':
                        item['plugin'] = name + '.py'
                        item['file'] = path.name
                    key = item.get('id')
                    if key and key in by_id:
                        by_id[key].update(item)
                    else:
                        merged.append(item)
                        if key:
                            by_id[key] = item
    return merged


def identity(row):
    key = str(row.get('id') or '').strip()
    return ('id', key) if key else ('title', row.get('title'), row.get('link'))


def main():
    load_dotenv()
    previous = records(OUTPUT)
    citations = []
    removed = set()
    for source in sources():
        if source.get('remove') is True:
            removed.add(identity(source))
            continue
        key = (source.get('id') or '').strip()
        row = dict(cite_with_manubot(key)) if key else {}
        row.update(source)
        if row.get('date'):
            row['date'] = format_date(str(row['date']) if not isinstance(row['date'], int) else row['date'])
        citations.append(row)

    if not citations:
        raise ValueError('Refusing to save an empty bibliography')
    expected = Counter(identity(row) for row in previous if identity(row) not in removed)
    missing = expected - Counter(map(identity, citations))
    if missing:
        raise ValueError(f'Unexpected citation losses: {dict(missing)}')
    with TemporaryDirectory(dir=DATA) as directory:
        temp = Path(directory) / OUTPUT.name
        save_data(temp, citations)
        if records(temp) != citations:
            raise ValueError('Citation YAML failed round-trip validation')
        temp.replace(OUTPUT)
    log(f'Saved {len(citations)} citations', level='SUCCESS')


if __name__ == '__main__':
    main()
