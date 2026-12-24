import assert from "node:assert/strict";
import { test } from "node:test";

import { coinNameBytes, defaultLaunchForm, limitCoinName, suggestTicker } from "../lib/launchpad-form.ts";

test("tickers are short initials of the meaningful title words", () => {
  assert.equal(suggestTicker("Smart Water Bottle"), "SWB");
  assert.equal(suggestTicker("1L Aluminum Smart Water Bottle with Temperature and Clock Display"), "ASWBTC");
  assert.equal(suggestTicker("Plant monitor"), "PLANT");
  assert.equal(suggestTicker("!!!"), "COIN");
});

test("the form starts from the design with optional links empty", () => {
  const form = defaultLaunchForm("  A".padEnd(60, "x"), "Measures water.");

  assert.equal(form.name.length, 32);
  assert.equal(form.description, "Measures water.");
  assert.equal("website" in form, false);
  assert.equal(form.twitter, "");
  assert.equal(form.telegram, "");
  assert.equal(form.initialBuySol, "0");
});

test("coin names fit pump.fun's 32 byte limit", () => {
  assert.equal(defaultLaunchForm("InkSync Smart Whiteboard \u2014 a wall whiteboard", "").name, "InkSync Smart Whiteboard");
  assert.equal(defaultLaunchForm("Compact USB-C Handheld with Color LCD and Buttons", "").name, "Compact USB-C Handheld");
  assert.equal(defaultLaunchForm("Lamp to go with", "").name, "Lamp to go with");
  for (const title of ["\u{1F680}".repeat(20), "\u00e9".repeat(40), "x".repeat(50), "Smart Bottle"]) {
    const { name } = defaultLaunchForm(title, "");
    assert.ok(name && coinNameBytes(name) <= 32 && !name.includes("\ufffd"), title);
  }
  assert.equal(limitCoinName("\u2014".repeat(20)), "\u2014".repeat(10));
});
