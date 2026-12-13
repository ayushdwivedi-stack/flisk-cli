// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import {
  checkReleaseParity,
  compareSemverTagsDesc,
  formatParityResult,
  normalizeReleaseTag,
  parseSemverTag,
  runParityCheck,
} from "./check-release-parity.mjs";

test("parseSemverTag and normalizeReleaseTag validate stable release tags", () => {
  assert.deepEqual(parseSemverTag("v1.4.78"), [1, 4, 78]);
  assert.equal(parseSemverTag("1.4.78"), null);
  assert.equal(parseSemverTag("v1.4.78-rc1"), null);
  assert.equal(parseSemverTag("rc-1.4.78"), null);
  assert.equal(normalizeReleaseTag("1.4.78"), "v1.4.78");
  assert.equal(normalizeReleaseTag("v1.4.78"), "v1.4.78");
  assert.equal(normalizeReleaseTag("not-a-tag"), null);
  assert.equal(compareSemverTagsDesc("v1.4.78", "v1.4.75") < 0, true);
});

test("checkReleaseParity fails when source tags are ahead of flisk-sh/releases (#211)", () => {
  const result = checkReleaseParity({
    sourceTags: ["v1.4.78", "v1.4.77", "v1.4.76", "v1.4.75", "v1.4.74", "rc-1.4.79"],
    binaryTags: ["v1.4.75", "v1.4.74"],
  });

  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ["v1.4.78", "v1.4.77", "v1.4.76"]);
  assert.equal(result.latestSourceTag, "v1.4.78");
  assert.equal(result.latestBinaryTag, "v1.4.75");
  const msg = formatParityResult({
    sourceRepo: "flisk-sh/flisk-cli",
    binaryRepo: "flisk-sh/releases",
    result,
  });
  assert.match(msg, /v1\.4\.78, v1\.4\.77, v1\.4\.76/);
  assert.match(msg, /flisk-sh\/releases/);
});

test("checkReleaseParity passes when recent source tags match binary releases and ignores older pre-binary tags", () => {
  const result = checkReleaseParity({
    sourceTags: ["v1.4.75", "v1.4.74", "v0.1.0", "rc-1.4.76"],
    binaryTags: ["v1.4.75", "v1.4.74"],
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.checkedTags, ["v1.4.75", "v1.4.74"]);
});

test("checkReleaseParity single-tag mode passes when present and fails when missing", () => {
  const present = checkReleaseParity({
    sourceTags: ["v1.4.75"],
    binaryTags: ["v1.4.75"],
    targetTag: "1.4.75",
  });
  assert.equal(present.ok, true);

  const missing = checkReleaseParity({
    sourceTags: ["v1.4.78"],
    binaryTags: ["v1.4.75"],
    targetTag: "v1.4.78",
  });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.missing, ["v1.4.78"]);
});

test("runParityCheck verifies a single tag against GitHub releases API", async () => {
  const mockFetch = async (url) => {
    if (url.endsWith("/releases/tags/v1.4.75")) {
      return { ok: true, status: 200, json: async () => ({ tag_name: "v1.4.75", draft: false }) };
    }
    if (url.endsWith("/releases/tags/v1.4.76")) {
      return { ok: true, status: 200, json: async () => ({ tag_name: "v1.4.76", draft: true }) };
    }
    return { ok: false, status: 404, json: async () => ({ message: "Not Found" }) };
  };

  const okRes = await runParityCheck(["--tag", "v1.4.75"], { fetchImpl: mockFetch });
  assert.equal(okRes.exitCode, 0);
  assert.match(okRes.message, /v1\.4\.75 is published/);

  const draftRes = await runParityCheck(["--version", "1.4.76"], { fetchImpl: mockFetch });
  assert.equal(draftRes.exitCode, 1);
  assert.match(draftRes.message, /draft/);

  const missingRes = await runParityCheck(["--tag", "v1.4.78"], { fetchImpl: mockFetch });
  assert.equal(missingRes.exitCode, 1);
  assert.match(missingRes.message, /v1\.4\.78/);

  const badArg = await runParityCheck(["--tag", "not-semver"], { fetchImpl: mockFetch });
  assert.equal(badArg.exitCode, 2);
});

test("runParityCheck recent-tags mode compares source tags against published non-draft binary releases", async () => {
  const mockFetch = async (url) => {
    if (url.includes("/repos/flisk-sh/flisk-cli/tags")) {
      return {
        ok: true,
        status: 200,
        json: async () => [{ name: "v1.4.78" }, { name: "v1.4.75" }],
      };
    }
    if (url.includes("/repos/flisk-sh/releases/releases")) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { tag_name: "v1.4.78", draft: true, prerelease: false },
          { tag_name: "v1.4.75", draft: false, prerelease: false },
        ],
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const res = await runParityCheck([], { fetchImpl: mockFetch });
  assert.equal(res.exitCode, 1);
  assert.match(res.message, /v1\.4\.78/);
});
