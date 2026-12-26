# Architecture

The current architecture and trust boundaries are documented in [ARCHITECTURE.md](../ARCHITECTURE.md). Shared commerce is served through Next.js HTTP adapters and a separately running official-SDK Streamable HTTP MCP service. The Gemini web agent uses that MCP service. See [the submission audit](SUBMISSION_AUDIT.md) for actual verification and remaining deployment work.
