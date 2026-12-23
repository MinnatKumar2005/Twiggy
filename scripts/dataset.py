"""Download, safely extract and validate the original Twiggy dataset (stdlib only)."""
import argparse, csv, hashlib, json, re, sys, urllib.request, zipfile
from pathlib import Path
from collections import Counter

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip'
ARCHIVE = ROOT / 'data/source/twiggy_genie_v1.zip'
DIRECTORY = ROOT / 'data/extracted/twiggy_genie_v1'
REPORT = ROOT / 'data/reports/validation.json'
FILES = {'README.md', 'restaurants.json', 'restaurants.csv', 'dishes.json', 'dishes.csv', 'intents.json'}

def download():
    ARCHIVE.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(URL, timeout=60) as response:
        data = response.read(20_000_001)
    if len(data) > 20_000_000: raise ValueError('Archive exceeds the download limit')
    ARCHIVE.write_bytes(data)
    print(f'Downloaded {len(data)} bytes')

def extract():
    DIRECTORY.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(ARCHIVE) as archive:
        names = {f'twiggy_genie_v1/{name}' for name in FILES}
        if set(archive.namelist()) != names: raise ValueError('Unexpected archive entries')
        if sum(i.file_size for i in archive.infolist()) > 10_000_000: raise ValueError('Archive exceeds extraction limit')
        for entry in archive.infolist():
            if (entry.external_attr >> 16) & 0o170000 == 0o120000: raise ValueError('Symlinks are not allowed')
            # Paths are an exact allowlist; no archive path is trusted for writing.
            (DIRECTORY / Path(entry.filename).name).write_bytes(archive.read(entry))
    print('Extracted all six original files')

def validate():
    failures=[]
    warnings=[]
    def check(condition, message):
        if not condition: failures.append(message)
    data={name:json.loads((DIRECTORY / f'{name}.json').read_text(encoding='utf-8')) for name in ['restaurants','dishes','intents']}
    restaurants,dishes,intents=data.values()
    rkeys={'id','name','city','cuisine','description','lat','lng','rating','open_hours','is_open','price_band'}
    dkeys={'id','restaurant_id','name','veg_type','jain_friendly','spice_level','allergens','price','prep_minutes','rating'}
    check(len(restaurants)==120,'Expected 120 restaurants')
    check(len(dishes)==3000,'Expected 3,000 dishes')
    check(len(intents)==40,'Expected 40 sample intents')
    for records,label in [(restaurants,'restaurants'),(dishes,'dishes'),(intents,'intents')]:
        check(len({r['id'] for r in records})==len(records),f'Duplicate identifiers in {label}')
    check({r['id'] for r in restaurants}=={f'R{i:03}' for i in range(1,121)},'Restaurant ID range differs')
    check({d['id'] for d in dishes}=={f'D{i:04}' for i in range(1,3001)},'Dish ID range differs')
    ids={r['id'] for r in restaurants}
    for r in restaurants:
        prefix=r['id']
        check(set(r)==rkeys,f'{prefix}: fields differ')
        check(-90<=r['lat']<=90 and -180<=r['lng']<=180,f'{prefix}: invalid coordinates')
        check(0<=r['rating']<=5 and r['price_band'] in [1,2,3,4],f'{prefix}: invalid rating/price band')
        check(type(r['is_open']) is bool,f'{prefix}: is_open must be boolean')
        check(bool(re.fullmatch(r'\d{2}:\d{2}-\d{2}:\d{2}',r['open_hours'])),f'{prefix}: invalid opening hours')
    for d in dishes:
        prefix=d['id']
        check(set(d)==dkeys,f'{prefix}: fields differ')
        check(d['restaurant_id'] in ids,f'{prefix}: orphan restaurant')
        check(d['veg_type'] in ['veg','egg','nonveg'],f'{prefix}: unknown diet')
        check(type(d['jain_friendly']) is bool,f'{prefix}: invalid Jain flag')
        check(not d['jain_friendly'] or d['veg_type']=='veg',f'{prefix}: inconsistent Jain classification')
        check(isinstance(d['allergens'],list) and all(isinstance(a,str) for a in d['allergens']),f'{prefix}: invalid allergens')
        check(d['price']>0 and round(d['price']*100)==d['price']*100,f'{prefix}: invalid price precision')
        check(isinstance(d['prep_minutes'],int) and d['prep_minutes']>0,f'{prefix}: invalid preparation time')
        check(d['spice_level'] in range(0,6) and 0<=d['rating']<=5,f'{prefix}: invalid spice/rating')
        if d['spice_level']==0: warnings.append(f'{prefix}: original spice_level=0 differs from README range 1–5; preserved unchanged')
    check(set(Counter(d['restaurant_id'] for d in dishes).values())=={25},'Expected 25 dishes per restaurant')
    for intent in intents:
        check(set(intent)=={'id','profile','text','expect'},f'Intent {intent["id"]}: unexpected fields')
        check(isinstance(intent['text'],str) and isinstance(intent['expect'],dict),f'Intent {intent["id"]}: invalid structure')
    # Independently compare CSV exports to their JSON source, including booleans and arrays.
    for name, records in [('restaurants',restaurants),('dishes',dishes)]:
        with (DIRECTORY / f'{name}.csv').open(encoding='utf-8',newline='') as handle: rows=list(csv.DictReader(handle))
        check(len(rows)==len(records),f'{name}: CSV count differs')
        for original,row in zip(records,rows):
            for key,value in original.items():
                parsed=row[key]
                if isinstance(value,bool): parsed=parsed.lower()=='true'
                elif isinstance(value,(int,float)): parsed=float(parsed)
                elif isinstance(value,list): parsed=parsed.split(';') if parsed else []
                check(parsed==value,f'{name} {original["id"]}: CSV mismatch in {key}')
    hashes={name:hashlib.sha256((DIRECTORY/name).read_bytes()).hexdigest() for name in sorted(FILES)}
    report={'source':URL,'archiveSha256':hashlib.sha256(ARCHIVE.read_bytes()).hexdigest(),'counts':{k:len(v) for k,v in data.items()},'cities':dict(Counter(r['city'] for r in restaurants)),'filesSha256':hashes,'failures':failures,'warnings':warnings,'warningCount':len(warnings),'valid':not failures}
    REPORT.parent.mkdir(parents=True,exist_ok=True)
    REPORT.write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='warnings'},indent=2))
    return not failures

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('command',choices=['download','extract','validate','all']);args=parser.parse_args()
    if args.command in ['download','all']: download()
    if args.command in ['extract','all']: extract()
    if args.command in ['validate','all']: sys.exit(0 if validate() else 1)
