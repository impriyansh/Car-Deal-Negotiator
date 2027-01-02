import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { findNearby, listDate, makeFile, milesBetween } from "../src/dealers.js";

const read = async (name) => JSON.parse(await readFile(new URL(`../public/dealers/${name}.json`, import.meta.url)));

test("makes are found by the names people use", () => {
  for (const [typed, file] of [["Audi", "audi"], [" chevy ", "chevrolet"], ["VW", "volkswagen"], ["Mercedes Benz", "mercedes-benz"], ["mercedes", "mercedes-benz"], ["Land Rover", "land-rover"], ["Toyotaa", null]]) assert.equal(makeFile(typed), file);
});

test("distances are right", () => {
  // Seattle to Portland is about 145 miles in a straight line.
  assert.ok(Math.abs(milesBetween([47.606, -122.332], [45.515, -122.678]) - 145) < 3);
});

test("finds real dealers near a ZIP code, nearest first", async () => {
  const audi = await findNearby({ make: "Audi", zip: "98104", radius: 50 }, read);
  assert.ok(audi.length >= 3);
  assert.ok(audi.some((d) => /Bellevue/.test(d.name) && /^\(425\) /.test(d.phone) && /WA 98005$/.test(d.address)));
  assert.ok(audi.every((d, i) => d.miles <= 50 && (!i || audi[i - 1].miles <= d.miles)));
  for (const [make, zip] of [["Toyota", "10001"], ["Ford", "75201"], ["Honda", "90012"], ["Chevy", "60601"], ["Subaru", "80202"]]) assert.ok((await findNearby({ make, zip, radius: 50 }, read)).length >= 5, `${make} near ${zip}`);
});

test("says what to fix when it can't look", async () => {
  await assert.rejects(findNearby({ zip: "98104" }, read), /make first/);
  await assert.rejects(findNearby({ make: "Audi", zip: "981" }, read), /5-digit/);
  await assert.rejects(findNearby({ make: "Tesla", zip: "98104" }, read), /set price/);
  await assert.rejects(findNearby({ make: "Audi", zip: "00000" }, read), /don't know where/);
  await assert.rejects(findNearby({ make: "Audi", zip: "98104" }, async () => { throw new Error("offline"); }), /didn't load/);
});

test("the list has no personal inboxes and only safe links", async () => {
  for (const make of ["ford", "audi", "toyota", "honda"]) {
    for (const d of await read(make)) {
      assert.ok(!d[9] || /^[a-z._-]*(sales|info|contact|internet|lead|customer|inquir|hello|bdc|ecommerce|newcar)/.test(d[9]), d[9]);
      assert.ok(!d[8] || /^https:\/\//.test(d[8]), d[8]);
    }
  }
});

test("a store isn't listed twice under two names", async () => {
  for (const make of ["audi", "honda", "ford", "toyota", "jeep"]) {
    const seen = new Set();
    for (const [name, street, city, state] of await read(make)) {
      if (!/\d/.test(street)) continue;
      const place = `${street}, ${city}, ${state}`.toLowerCase();
      assert.ok(!seen.has(place), `${name} at ${place}`);
      seen.add(place);
    }
  }
});

test("the page can say when the list was made", async () => {
  assert.equal(await listDate(async () => ({ release: "2026-12-16.0" })), "December 16, 2026");
  assert.match(await listDate(read), /^[A-Z][a-z]+ \d+, 20\d\d$/);
});
