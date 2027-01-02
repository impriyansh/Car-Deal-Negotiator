"""Makes the dealer list in public/dealers from open map data.

It reads the places file from Overture Maps (about 24 million US places, straight from
their public storage), keeps the stores that sell new cars, and writes one small file per
make, plus the middle of every ZIP code. Takes about two minutes and needs no account.

    pip install pyarrow pandas
    python tools/make-dealers.py            # the newest release
    python tools/make-dealers.py 2026-12-16.0

The releases are listed at https://docs.overturemaps.org/release/
"""
import collections, json, math, os, re, sys
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq

OUT = os.environ.get("OUT", "public/dealers")
options = {"proxy_options": os.environ["HTTPS_PROXY"]} if os.environ.get("HTTPS_PROXY") else {}
if os.environ.get("SSL_CERT_FILE"): options["tls_ca_file_path"] = os.environ["SSL_CERT_FILE"]
store = fs.S3FileSystem(anonymous=True, region="us-west-2", **options)
RELEASE = sys.argv[1] if len(sys.argv) > 1 else max(f.base_name for f in store.get_file_info(fs.FileSelector("overturemaps-us-west-2/release")))
files = [f.path for f in store.get_file_info(fs.FileSelector(f"overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place"))]

# ---------- 1. Read the US part of the map ----------
def us_parts(path):
    """Each file is cut in parts that know which area they cover, so we only read the US ones."""
    meta = pq.ParquetFile(store.open_input_file(path)).metadata
    at = {meta.row_group(0).column(i).path_in_schema: i for i in range(meta.num_columns)}
    parts = []
    for g in range(meta.num_row_groups):
        s = lambda c: meta.row_group(g).column(at[f"bbox.{c}"]).statistics
        west, east, south, north = s("xmin").min, s("xmax").max, s("ymin").min, s("ymax").max
        if (west < -66 and east > -125 and south < 49.5 and north > 24.4) or (west < -130 and south < 72 and north > 18): parts.append(g)
    return [(path, parts[i:i + 8]) for i in range(0, len(parts), 8)]

COLUMNS = ["names.primary", "confidence", "websites", "emails", "phones", "brand.names.primary", "addresses", "operating_status", "taxonomy.primary", "bbox.xmin", "bbox.ymin"]
def read(job):
    t = pq.ParquetFile(store.open_input_file(job[0])).read_row_groups(job[1], columns=COLUMNS, use_threads=False)
    first = pc.list_element(pc.if_else(pc.greater(pc.list_value_length(t["addresses"]), 0), t["addresses"], None), 0)
    here = pc.fill_null(pc.equal(pc.struct_field(first, "country"), "US"), False)
    zips = pd.DataFrame({"zip": pc.struct_field(first, "postcode").to_pandas(), "lon": pc.struct_field(t["bbox"], "xmin").to_pandas(), "lat": pc.struct_field(t["bbox"], "ymin").to_pandas()})[here.to_pandas()].dropna()
    sells = pc.fill_null(pc.is_in(pc.struct_field(t["taxonomy"], "primary"), pa.array(["auto_dealer", "vehicle_dealer"])), False)
    return t.filter(pc.and_(here, sells)), zips.assign(zip=zips.zip.str[:5])

def read_map():
    with ThreadPoolExecutor(16) as pool:
        jobs = [job for part in pool.map(us_parts, files) for job in part]
        tables, zips = zip(*pool.map(read, jobs))
    return pa.concat_tables(tables).to_pandas(), pd.concat(zips)

# ---------- 2. The middle of every ZIP code ----------
def zip_centers(zips):
    zips = zips[zips.zip.str.match(r"^\d{5}$")]
    z = zips.groupby("zip").agg(lat=("lat", "median"), lon=("lon", "median"), n=("lat", "size"))
    z = z[z.n >= 3]  # one or two places is probably a typo
    return z.drop(["00000", "99999"], errors="ignore")  # what people type when they don't know

# ---------- 3. Which makes does a store sell? ----------
def words(pattern): return re.compile(pattern, re.I)

# What to look for in a store's name.
MAKES = {
    "Acura": "acura", "Alfa Romeo": "alfa ?romeo", "Audi": "audi", "BMW": "bmw", "Buick": "buick", "Cadillac": "cadillac",
    "Chevrolet": "chevrolet|chevy", "Chrysler": "chrysler", "Dodge": "dodge", "Fiat": "fiat", "Ford": "ford", "GMC": "gmc",
    "Honda": "honda", "Hyundai": "hyundai", "Infiniti": "infiniti", "Jaguar": "jaguar", "Jeep": "jeep", "Kia": "kia",
    "Land Rover": "land ?rover", "Lexus": "lexus", "Maserati": "maserati", "Mazda": "mazda", "Mercedes-Benz": "mercedes(?:[- ]?benz)?",
    "Mitsubishi": "mitsubishi", "Nissan": "nissan", "Porsche": "porsche", "Subaru": "subaru", "Toyota": "toyota",
    "Volkswagen": "volkswagen|vw", "Volvo": "volvo",
}
IN_NAME = {make: words(rf"\b(?:{pattern})\b") for make, pattern in MAKES.items()} | {
    # These are also everyday words or place names, so they need more around them.
    "Genesis": words(r"\bgenesis (?:of|at|north|south)\b|\bgenesis$|\bhyundai (?:and |& )?genesis\b"),
    "Lincoln": words(r"\b(?:ford|mercury)[ ,/&-]+lincoln\b|\blincoln (?:of|mercury|at)\b|(?<!of )(?<!of north )\blincoln$"),
    "Mini": words(r"\bmini (?:of|at|north|south)\b|^mini \w+$|(?<!used )\bmini$"),
    "Ram": words(r"\b(?:jeep|dodge|chrysler|cdj)[ ,/&-]+(?:and )?ram\b|\bram trucks?\b"),
}
CDJR = words(r"\bcdjr?f?\b")  # short for Chrysler, Dodge, Jeep, Ram

# Words that mean it's not the new-car store itself.
NOT_A_STORE = words(r"\b(?:service|parts|collision|body|repair|rental|rent|leasing|used|pre-?owned|certified|powersports?|motorcycles?|cycles?|marine|boats?|rv|trailers?|salvage|wreckers?|detail(?:ing)?|tires?|quick lane|express|commercial|fleet|towing|specialists?|independent|credit|finance|insurance|museum|club|racing|performance|customs?|classics?|vintage|buyers?|wash|glass|tint|keys?|hub|cherokee|wrangler|wheels?|sells?|girl|concierge|your|español|espanol|mansion|stadium|forum|team at|sales event|w/|salesman|sales ?(?:person|man|consultant|rep)|with|by|@|and me|guy|seller|cash|export|imports? auto|construction|equipment|tractors?|heavy)\b")
# Salespeople often have their own page, such as "Sam at Example Ford" or "Pat Lee - Example Ford".
PERSON = words(r"\b(?:at|for|from|@|-)\s+\w+.*\b(?:ford|toyota|honda|chevrolet|nissan|kia|hyundai)\b")
def is_person(name):
    before = name.split(" - ")[0]
    return bool(PERSON.search(name)) or (before != name and len(before.split()) == 2 and not any(x.search(before) for x in IN_NAME.values()))

def site_of(url):
    found = re.match(r"https?://([^/?#:]+)", url or "", re.I)
    return found.group(1).lower() if found else ""
# The car maker's own site is no use for writing to one store.
MAKERS_SITE = words(r"^(?:automobiles\.honda\.com|corporate\.ford\.com|(?:www\.)?(?:fordvehicles|nissan-global|maseratiusa|mercedes-benz|alfaromeo)\.com|.*\.nissan\.co\.jp|t\.mtrbio\.com|(?:www\.)?horizon\.fr)$|^(?:www\.)?(?:acura|alfaromeousa|audi|audiusa|bmwusa|bmw|buick|cadillac|chevrolet|chrysler|dodge|fiatusa|ford|genesis|gmc|honda|hyundaiusa|hyundai|infinitiusa|jaguarusa|jaguar|jeep|kia|landroverusa|landrover|lexus|lincoln|maserati|mazdausa|mbusa|miniusa|mitsubishicars|nissanusa|porsche|ramtrucks|subaru|toyota|vw|volvocars|gm)\.com$")
NOT_THEIR_SITE = words(r"facebook|instagram|yelp|linkedin|twitter|business\.site|google|cars\.com|autotrader|cargurus|edmunds|carfax|dealerrater|mapquest|foursquare|bit\.ly|linktr|youtube|tiktok|yellowpages|craigslist")

# Only shared inboxes. An address with a person's name in it doesn't belong in a public list.
SHARED_INBOX = words(r"^(?:new|internet|online|web|e-?)?[._-]?(?:sales|info|information|contact|contactus|internet|internetsales|leads?|customer|customercare|customerservice|inquir(?:y|ies)|hello|bdc|ecommerce|webleads?|newcars?|onlinesales)(?:team|dept|department|manager)?\d?@")
NOT_THEIR_INBOX = words(r"@(?:gmail|yahoo|hotmail|aol|outlook|icloud|msn|live|comcast|att|sbcglobal|bellsouth|verizon|example)\.|motosnap|adfxml|xmlleads|example")
def is_shared(email):
    return bool(re.fullmatch(r"[\w.+-]+@[\w.-]+\.[a-z]{2,}", email or "", re.I) and SHARED_INBOX.search(email) and not NOT_THEIR_INBOX.search(email))

# Does the web address have the store's name in it? That's the best sign it's the store itself,
# and not a salesperson's page.
PLAIN = {"motors", "motor", "auto", "autos", "cars", "sales", "center", "group", "dealership", "automotive", "company"}
def matches_site(name, site):
    return any(len(w) > 3 and w not in PLAIN and w in site.replace("-", "") for w in re.findall("[a-z]+", name.lower().replace("'", "")))

STELLANTIS = {"Chrysler", "Dodge", "Jeep", "Ram"}
def named_in(name):
    makes = {make for make, pattern in IN_NAME.items() if pattern.search(name)}
    return makes | STELLANTIS if makes & STELLANTIS or CDJR.search(name) else makes  # nearly always sold together

def makes_of(name, brand, site, city):
    makes = {make for make, pattern in IN_NAME.items() if pattern.search(name)}
    # In Lincoln, Nebraska, most stores have "Lincoln" in their name.
    if city == "Lincoln" and not re.search(r"ford[ ,/&-]+lincoln|^lincoln of", name, re.I): makes.discard("Lincoln")
    if name.lower().startswith("bill dodge"): makes.discard("Dodge")  # he sells other makes
    if CDJR.search(name): makes |= STELLANTIS
    if makes: return makes
    makes = {make for make in IN_NAME if make.lower() == brand.lower()}
    # Some stores leave the make out of their name but have it in their web address.
    if not makes and matches_site(name, site): makes = {make for make, pattern in MAKES.items() if len(make) > 4 and re.search(pattern, site)}
    return makes if len(makes) <= 3 else set()

STATES = set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split())
def tidy(text): return re.sub(r"\s+", " ", text or "").replace("’", "'").strip()
def some(values): return [] if values is None else [v for v in values if v]

def to_store(place):
    """One place on the map as a store, or None when it isn't a new-car store we can use."""
    name, address = tidy(place.names["primary"]), place.addresses[0]
    street, city, state = tidy(address["freeform"]), address["locality"], (address["region"] or "").removeprefix("US-")
    brand = ((place.brand or {}).get("names") or {}).get("primary") or ""
    site = next((site_of(u) for u in some(place.websites) if site_of(u) and not NOT_THEIR_SITE.search(u) and not MAKERS_SITE.search(site_of(u))), "")
    phone = next((re.sub(r"\D", "", p)[-10:] for p in some(place.phones)), "")
    email = next((e.lower() for e in some(place.emails) if is_shared(e)), "")
    makes = makes_of(name, brand, site.removeprefix("www."), city)
    if any("powersports.honda" in u for u in some(place.websites)): return None  # motorcycles
    if not makes or NOT_A_STORE.search(name) or is_person(name) or len(name) > 60: return None
    if state not in STATES or len(street) < 5 or not city or not (phone or site): return None
    if name.isupper() and len(name) > 8: name = re.sub("[A-Z][A-Z']+", lambda m: m.group() if m.group() in ("GMC", "BMW", "CDJR", "MINI") else m.group().capitalize(), name)
    # Some addresses repeat the city and state at the end of the street.
    street = re.sub(rf"[,\s]+{re.escape(city)},?\s+{state}\b.*$|,\s*{re.escape(city)},.*$", "", street, flags=re.I)
    # A store that's listed as just "Audi" gets its city too, so you can tell them apart.
    if name.lower() in {m.lower() for m in IN_NAME}: name = f"{name} {city}"
    just_make = plain(name) in {plain(f"{m} {city}") for m in IN_NAME}
    return {"name": name, "just_make": just_make, "named": named_in(name), "makes": makes, "street": street, "city": city, "state": state, "zip": (address["postcode"] or "")[:5], "lat": place.bbox["ymin"], "lon": place.bbox["xmin"],
            "phone": phone, "site": site, "email": email, "sure": place.confidence}

# ---------- 4. The same store is often listed more than once ----------
def miles(a, b): return math.hypot(a["lat"] - b["lat"], (a["lon"] - b["lon"]) * math.cos(math.radians(a["lat"]))) * 69

SHORT = {"boulevard": "blvd", "street": "st", "avenue": "ave", "road": "rd", "drive": "dr", "highway": "hwy", "parkway": "pkwy", "turnpike": "tpke", "lane": "ln", "east": "e", "west": "w", "north": "n", "south": "s"}
def plain(text): return " ".join(SHORT.get(w, w) for w in re.findall(r"[a-z0-9]+", text.lower()))

def signs(s):
    """What two listings of one store can have in common, and how many miles apart they can then be."""
    found = []
    # The point on the map can be far off, so an equal address counts at any distance.
    if re.search(r"\d", s["street"]): found.append((("street", plain(s["street"]), s["city"].lower(), s["state"]), 9999))
    if s["phone"]: found.append((("phone", s["phone"]), 25))
    if s["site"]: found.append((("site", s["site"].removeprefix("www.")), 10))
    found.append((("name", *sorted(plain(s["name"]).split())), 10))
    return found

def is_same(a, b, sign):
    if not a["makes"] & b["makes"]: return False
    if sign and sign[0] == "street": return True
    # "Example Honda" and "Example Kia" are two stores, even with one phone number.
    if a["named"] and b["named"] and not a["named"] & b["named"]: return False
    # Plain names such as "Honda Orlando" can be two stores in one city.
    return not (sign and sign[0] == "name" and a["just_make"] and b["just_make"])

def merge(stores):
    # The best listing goes first, and the others only fill in what it's missing.
    stores.sort(key=lambda s: (not matches_site(s["name"], s["site"]), not s["site"], -s["sure"]))
    kept, squares, by_sign = [], collections.defaultdict(list), collections.defaultdict(list)
    for s in stores:
        x, y = round(s["lat"] * 20), round(s["lon"] * 20)
        twin = next((k for sign, far in signs(s) for k in by_sign[sign] if is_same(k, s, sign) and miles(k, s) < far), None)
        # Or it's right next door. The squares save us from comparing every pair in the country.
        twin = twin or next((k for i in (-1, 0, 1) for j in (-1, 0, 1) for k in squares[x + i, y + j] if is_same(k, s, None)
                             and (miles(k, s) < .12 or (miles(k, s) < .5 and k["street"].lower()[:6] == s["street"].lower()[:6]))), None)
        if twin:
            twin["makes"] |= s["makes"]
            for key in ("phone", "site", "email"): twin[key] = twin[key] or s[key]
        else:
            twin = s
            squares[x, y].append(s)
            kept.append(s)
        for sign, _ in signs(s): by_sign[sign].append(twin)
    return kept

# ---------- 5. Write the files ----------
def save(name, data):
    with open(f"{OUT}/{name}.json", "w") as f: json.dump(data, f, separators=(",", ":"), ensure_ascii=False)

def to_row(s):
    return [s["name"], s["street"], s["city"], s["state"], s["zip"], round(s["lat"], 3), round(s["lon"], 3), s["phone"], s["site"] and f"https://{s['site']}", s["email"]]

def check(rows):
    """Stop before saving when something went wrong, such as half the map missing."""
    for make, new in rows.items():
        try: old = len(json.load(open(f"{OUT}/{slug(make)}.json")))
        except FileNotFoundError: continue
        if len(new) < old * .8: sys.exit(f"{make} went from {old} stores to {len(new)}. Nothing was saved.")

def slug(make): return re.sub(r"\W+", "-", make.lower())

def main():
    places, zips = read_map()
    places = places[(places.confidence >= .6) & (places.operating_status.fillna("open") == "open")]
    stores, before = [s for s in map(to_store, places.itertuples()) if s], None
    # A merged store can sell more makes than either listing said, so look again until nothing changes.
    while len(stores) != before: before, stores = len(stores), merge(stores)
    rows = {make: sorted((to_row(s) for s in stores if make in s["makes"]), key=lambda r: (r[3], r[2], r[0], r[1])) for make in IN_NAME}
    centers = zip_centers(zips)
    check(rows)
    if len(centers) < 30000: sys.exit(f"Only {len(centers)} ZIP codes. Nothing was saved.")
    os.makedirs(OUT, exist_ok=True)
    for make, stores_of in rows.items():
        save(slug(make), stores_of)
        print(make, len(stores_of))
    for digit in "0123456789":
        save(f"zip-{digit}", {code: [round(r.lat, 2), round(r.lon, 2)] for code, r in centers[centers.index.str.startswith(digit)].iterrows()})
    save("updated", {"release": RELEASE, "stores": len(stores)})
    print(len(stores), "stores and", len(centers), "ZIP codes")

if __name__ == "__main__": main()
