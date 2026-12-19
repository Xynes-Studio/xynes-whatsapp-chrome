import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("manifest requests only temporary tab access, scripting, and local storage", async () => {
  const manifest = JSON.parse(await readFile(new URL("../../public/manifest.json", import.meta.url), "utf8"));
  const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, pkg.version);
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "storage"]);
  for (const field of [
    "optional_permissions", "host_permissions", "optional_host_permissions",
    "content_scripts", "externally_connectable",
  ]) {
    assert.equal(manifest[field], undefined, field);
  }
});
