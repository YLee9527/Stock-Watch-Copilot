import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
const at = path => new URL("../" + path, import.meta.url);
const read = async path => JSON.parse(await readFile(at(path), "utf8"));
const manifest = await read("manifest.json");
assert.equal(manifest.protocolVersion, 1);
for (const path of Object.values(manifest.documents)) await access(at(path));
const caps = await read("fixtures/capabilities.json");
assert.equal(caps.serviceId, manifest.serviceId);
assert.equal(caps.contractVersion, manifest.contractVersion);
const snapshot = await read("fixtures/snapshot.json");
const changes = await read("fixtures/changes.json");
assert.equal(snapshot.nextPage, null);
assert.equal(changes.events[0].cursor, changes.cursor);
assert.equal(changes.events[0].change.record.key, snapshot.records[0].key);
const openapi = await read("openapi.json");
const asyncapi = await read("asyncapi.json");
assert.match(openapi.openapi, /^3\.1\./);
assert.equal(asyncapi.asyncapi, "3.0.0");
assert.equal(openapi.info.version, manifest.contractVersion);
assert.equal(asyncapi.info.version, manifest.contractVersion);
const v1 = ["/health", "/capabilities", "/snapshot", "/changes", "/events", "/reports/{kind}/{id}"];
for (const route of v1) {
  const operations = openapi.paths[manifest.basePath + route];
  assert.deepEqual(Object.keys(operations), ["get"]);
}
assert.equal(asyncapi.channels.events.address, manifest.basePath + "/events");
assert.deepEqual(openapi.security, [{ bearerAuth: [] }]);
assert.equal(manifest.readOnly, true);

async function checkReferences(value) {
  if (!value || typeof value !== "object") return;
  if (typeof value.$ref === "string" && value.$ref.startsWith("./schemas/")) {
    const schema = await read(value.$ref);
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  }
  for (const child of Object.values(value)) await checkReferences(child);
}
await checkReferences(openapi);
await checkReferences(asyncapi);
const snapshotSchema = await read("schemas/Snapshot.json");
assert.equal(snapshotSchema.properties.cursor.type, "string");
assert.equal(snapshotSchema.properties.records.type, "array");
