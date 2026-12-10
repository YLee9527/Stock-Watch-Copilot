# Guanyan Desk External Data Service

Use this kit to connect a Gateway or a coding agent to the read-only Guanyan Desk service. Start in application Settings → External Data Service. Enable loopback access and issue one scoped token per consumer. Set GUANYAN_URL and GUANYAN_TOKEN in the consumer environment.

- [Machine-readable provider manifest](manifest.json)
- [Integration and recovery guide](guide.md)
- [Agent instructions](AGENTS.md) and [LLM entry point](llms.txt)
- [OpenAPI](openapi.json), [AsyncAPI](asyncapi.json) and [JSON Schema](schemas/Snapshot.json)
- [Examples](examples), [contract fixtures](fixtures), [contract validation](contract-tests.md) and [changelog](CHANGELOG.md)

The examples use Node.js 24+ for REST polling, Python 3 for SSE, and curl for inspecting a snapshot and stream. All use the same synthetic contract fixtures for offline checks.
