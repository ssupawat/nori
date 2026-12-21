# nori

**nori**: import a spreadsheet, get an API.

Run one binary, sign in as admin, import an .xlsx, and every sheet becomes a table with a CRUD API, accounts, and an admin dashboard behind login. One private place for your data, and a stable contract any frontend can be built against. No external database, and every value is a string, same as a spreadsheet cell.

nori is for internal tools: the back office of your own business, used by your team, not apps open to the public.

- **Import becomes API**: typed columns, search, sort, pagination, append imports, .xlsx export
- **Accounts and keys**: admin dashboard, human sessions, revocable API keys for agents and scripts (admin / editor / viewer / builder)
- **Audit and backups**: audit trail of every change, scheduled JSON backups, `nori check` / `nori compact` / `nori restore`

## Quick start

### Deploy with your agent

To put nori online, paste this into Claude Code, Cursor or Codex:

```
Deploy nori to Fly.io for me by following https://raw.githubusercontent.com/ssupawat/nori/main/docs/agent-deploy.md
```

The agent installs flyctl, has you sign in, and deploys the latest release ([docs/agent-deploy.md](docs/agent-deploy.md)).

### Run it on your computer

Download the zip for your system from [Releases](https://github.com/ssupawat/nori/releases/latest), unzip it, and run:

```sh
ADMIN_PASS=change-me ./nori    # admin password: 8+ characters
```

Open http://localhost:8080, sign in as admin, then import an .xlsx (no file at hand: `GET /api/sample.xlsx` generates one).

### Build from source

```sh
(cd ui && npm ci && npm run build)   # builds the dashboard (Node 22)
go build -o nori .
ADMIN_PASS=change-me ./nori -addr :8080 -data ./data
```

## Documentation

- [docs/api.md](docs/api.md): the whole API, endpoints, auth and roles, column types, import format
- [docs/deploy.md](docs/deploy.md): deploying (Fly.io and anywhere else), day-2 operations, backups
- [docs/configuration.md](docs/configuration.md): flags, subcommands, white labeling, limits, performance model
- [ARCHITECTURE.md](ARCHITECTURE.md): the core ideas
