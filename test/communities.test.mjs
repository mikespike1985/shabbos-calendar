import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMUNITIES } from "../communities.js";

const GROUPS = ["UK", "USA", "Canada", "Europe", "Australia & NZ", "South Africa"];

test("community list is substantial and well-formed", () => {
  assert.ok(COMMUNITIES.length >= 80, `only ${COMMUNITIES.length}`);
  for (const c of COMMUNITIES) {
    assert.ok(GROUPS.includes(c.group), `bad group ${c.group}`);
    assert.ok(Number.isInteger(c.id) && c.id > 0, `bad id for ${c.name}`);
    assert.ok(typeof c.name === "string" && c.name.length > 1);
  }
});

test("ids are unique, names unique within a group, every group populated", () => {
  assert.equal(new Set(COMMUNITIES.map((c) => c.id)).size, COMMUNITIES.length);
  for (const g of GROUPS) {
    const names = COMMUNITIES.filter((c) => c.group === g).map((c) => c.name);
    assert.ok(names.length > 0, `empty group ${g}`);
    assert.equal(new Set(names).size, names.length, `duplicate name in ${g}`);
  }
});

test("Manchester is present with Hebcal's geoname id", () => {
  assert.ok(COMMUNITIES.some((c) => c.group === "UK" && c.name === "Manchester" && c.id === 2643123));
});

test("ordered by group then name", () => {
  const key = (c) => `${GROUPS.indexOf(c.group)}|${c.name}`;
  assert.deepEqual(COMMUNITIES.map(key), [...COMMUNITIES.map(key)].sort());
});

test("every community names its country so the page can offer a country picker", () => {
  for (const c of COMMUNITIES) assert.ok(typeof c.country === "string" && c.country.length > 1, `no country for ${c.name}`);
  const uk = COMMUNITIES.find((c) => c.name === "Manchester");
  assert.equal(uk.country, "United Kingdom");
  assert.equal(COMMUNITIES.find((c) => c.name === "Paris").country, "France");
  assert.equal(COMMUNITIES.find((c) => c.name === "Auckland").country, "New Zealand");
});
