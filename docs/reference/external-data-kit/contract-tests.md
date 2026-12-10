# Contract checks

Use only the included synthetic fixtures in developer and CI checks. No token or app database is required for the offline part.

- Run node examples/check-fixtures.mjs to check asset paths, protocol versions, and the fixture's record and cursor references.
- Use a JSON Schema Draft 2020-12 validator for fixtures/snapshot.json, fixtures/changes.json, fixtures/health.json and fixtures/capabilities.json with the matching schemas. Validate openapi.json with an OpenAPI 3.1 validator and asyncapi.json with an AsyncAPI 3.0 validator.
- In the application repository run cargo test --manifest-path src-tauri/Cargo.toml --locked external_data:: --lib. It compares generated artifacts and exercises a real loopback listener with a temporary database and synthetic rows.
- For native acceptance start the installed app with a temporary grant, check disabled/loopback/LAN modes, apply a data change, revoke and rotate tokens during an SSE connection, reconnect using a snapshot cursor, and inspect the exported ZIP. See the architecture document for performance and Mac mini M4 criteria.
