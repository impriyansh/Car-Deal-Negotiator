// Finds new-car dealers near a ZIP code. The list comes with the page, so nothing
// you type leaves your browser. tools/make-dealers.py makes the files.

// Each make has its own file. Some makes go by more than one name.
const MAKES = ["Acura", "Alfa Romeo", "Audi", "BMW", "Buick", "Cadillac", "Chevrolet", "Chrysler", "Dodge", "Fiat", "Ford", "Genesis", "GMC", "Honda", "Hyundai", "Infiniti", "Jaguar", "Jeep", "Kia", "Land Rover", "Lexus", "Lincoln", "Maserati", "Mazda", "Mercedes-Benz", "Mini", "Mitsubishi", "Nissan", "Porsche", "Ram", "Subaru", "Toyota", "Volkswagen", "Volvo"];
const ALSO = { chevy: "chevrolet", vw: "volkswagen", mercedes: "mercedes-benz", benz: "mercedes-benz", "range-rover": "land-rover", landrover: "land-rover", alfa: "alfa-romeo", "mini-cooper": "mini" };
// These sell straight to you at a set price, so there are no dealers to play against each other.
const NO_DEALERS = ["tesla", "rivian", "lucid", "polestar", "scout"];
const slug = (s) => String(s ?? "").toLowerCase().trim().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");

export function makeFile(make) {
  const s = slug(make);
  const name = ALSO[s] ?? s;
  return MAKES.some((m) => slug(m) === name) ? name : null;
}

export function milesBetween([lat1, lon1], [lat2, lon2]) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 7918 * Math.asin(Math.sqrt(a));
}

const phone = (p) => (/^\d{10}$/.test(p) ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : "");

async function load(name) {
  const r = await fetch(`./dealers/${name}.json`);
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

// The day the map data is from, such as "December 16, 2026".
export async function listDate(read = load) {
  const { release } = await read("updated");
  return new Date(`${release.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

// Gives back the dealers inside the radius, nearest first. When something is missing it throws
// an error with a message the person can act on.
export async function findNearby({ make, zip, radius = 50 }, read = load) {
  if (!make) throw new Error("Fill in the make first, such as Toyota.");
  if (NO_DEALERS.includes(slug(make))) throw new Error(`${make} sells straight to you at a set price, so there are no dealers to compare.`);
  const file = makeFile(make);
  if (!file) throw new Error(`"${make}" isn't on our list. Check the spelling, or add dealers yourself below.`);
  if (!/^\d{5}$/.test(zip ?? "")) throw new Error("Fill in your 5-digit ZIP code first.");
  const files = await Promise.all([read(`zip-${zip[0]}`), read(file)]).catch(() => { throw new Error("The dealer list didn't load. Check your connection and try again."); });
  const here = files[0][zip];
  if (!here) throw new Error(`We don't know where ${zip} is. Try a ZIP code next to it.`);
  return files[1]
    .map(([name, street, city, state, code, lat, lon, tel, website, email]) => ({
      name, city, address: `${street}, ${city}, ${state} ${code}`.trim(), phone: phone(tel), website: website || null, email: email || "", miles: milesBetween(here, [lat, lon]),
    }))
    .filter((d) => d.miles <= (radius || 50))
    .sort((a, b) => a.miles - b.miles);
}
