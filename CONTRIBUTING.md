# Contributing to MeshOps

## Development model
MeshOps is developed through focused branches and pull requests. Claude Code and Codex may work in parallel, but their file ownership is separated to reduce merge conflicts.

## Branch naming
- `claude/<short-task>`
- `codex/<short-task>`
- `chore/<short-task>`
- `fix/<short-task>`

## Pull requests
- Target `main`.
- Link the issue being addressed.
- Do not merge your own PR.
- Include a concise summary, design notes, tests run, screenshots when relevant, limitations, permissions required and follow-up issues.
- Keep commits focused and avoid unrelated formatting or refactors.

## Collaboration contract
- Claude owns the React/TypeScript UI paths listed in `CLAUDE.md`.
- Codex owns the Rust/Tauri core paths listed in `AGENTS.md` and its assigned issue.
- Both agents must use `docs/contracts/desktop-ipc-v1.md` as the integration boundary.
- Shared contract changes require an issue or PR discussion before implementation.
- The repository owner/maintainer coordinates reviews and integration.

## Security and privacy
Never commit credentials, API tokens, private keys, device MAC addresses, local network exports or packet captures. Use synthetic fixtures. Network discovery must have explicit target authorisation and scope validation. Keep router-changing actions disabled until a dedicated reviewed feature and safety tests exist.

## Quality expectations
Run the relevant formatters, linters and tests. New domain logic requires tests. UI must label demo data and handle unavailable permissions/backend status gracefully. Document platform-specific limitations rather than silently degrading.
