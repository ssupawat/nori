# Deploy and operations

nori is one process over one file, so any host that hands you a disk works.

## Fly.io

Letting a coding agent do it: [agent-deploy.md](agent-deploy.md) walks it through these same steps.

```sh
TAG=$(curl -fsSL https://api.github.com/repos/ssupawat/nori/releases/latest | grep -m1 '"tag_name"' | cut -d '"' -f4)
cp fly.toml.example fly.toml                        # then set app and primary_region in it
fly apps create <app>
fly volumes create nori_data --size 1 --region sin -a <app> -y   # same region as the app
fly secrets set ADMIN_PASS=... -a <app> --stage     # required on first boot, 8+ characters
fly deploy --dockerfile Dockerfile.flyio --build-arg NORI_VERSION=$TAG --ha=false
```

- **The image.** `Dockerfile.flyio` downloads the release zip for `NORI_VERSION` (required) and checksum-verifies it, so Fly's builder needs no Go or Node toolchain: upgrading is the same deploy with a newer tag. arm64 machines add `--build-arg NORI_ARCH=arm64`. The plain `Dockerfile` builds from source for hosts without releases.
- **One machine, always.** Deploy with `--ha=false`. Two machines cannot share a volume; nori is single-node by design, and needing a cluster is the migration signal.
- **Memory.** `fly.toml.example` gives the machine 1 GB, which `GOMEMLIMIT` in the same file assumes. The row cache holds about 0.9 KB per row; for bigger tables raise both together.
- **The volume** mounts at `/data` and holds the data file and the dumps (`-data /data/nori -backup-dir /data/backups`), so losing the volume loses both; see [Offsite copies](#offsite-copies).
- **Size the volume, not the schedule.** Dumps are full copies and `-backup-keep` (default 7) trims the oldest, so backup space stays at 7 dumps however often they run. 1 GB fits a typical business for years; `fly volumes extend` grows it later.
- **Every deploy backs up too.** Stopping the server (deploy included) writes a shutdown dump to the volume before the old machine goes away, and uploads it when offsite copies are set. `kill_timeout = 60` in `fly.toml.example` gives it time.

To try the image locally, podman builds and runs it the same way: `podman build -f Dockerfile.flyio --build-arg NORI_VERSION=$TAG -t nori . && podman run --rm -v ./data:/data -p 8080:8080 -e ADMIN_PASS=change-me nori`.

### At the ceiling

Verified at the limits (200,000 rows × 256 columns, 2026-10):

- Disk is never the constraint: the table is about 1.8 GB on disk.
- Memory is. Reading or running `nori check` on a max-width table decodes it whole, about 8-10 GB of RAM, past the 1 GB tier.
- So keep max-width tables to a few thousand rows on small machines, or run wide workloads on 16 GB. Dumps stream row by row and never hold the table in memory.
- For realistic widths, the numbers in [configuration.md](configuration.md#performance-model) apply.

The dashboard is admin-only; editor and viewer accounts are API identities for the frontends you build (see [api.md](api.md)).

## Day 2 operations

- **Upgrades**: stop the server (if `-backup-dir` is configured, a dump is written on shutdown), replace the binary, start again. The data dir keeps working across versions; no migration step.
- **Keep it running**: run under systemd / launchd with restart-on-crash. Logs go to stdout.
- **Monitor**: point any uptime checker at `/api/health` (public). Request volume and table capacity: `GET /api/usage` or the Dashboard. Server version, data size, free disk and last backup: `GET /api/status` or the status line at the top of the Dashboard. Watch free disk space too: reads keep working from cache when the disk is full, writes return 500 until space is freed.
- **Rotate a password**: `PATCH /api/users/{name}` with `{"password": "..."}` (admin). Changing a password signs that user out everywhere, so a leaked credential stops working immediately. The change is recorded in the audit trail. Your own password: Settings > Account (other sessions are signed out, the current one stays).
- **Investigate a change**: `GET /api/audit?table=X` (or add `rowId=`) shows who changed what, newest first.
- **Troubleshoot**: add `-trace` for per-stage timings, `-pprof 127.0.0.1:6060` for CPU/heap profiles.
- **Maintenance** (`nori check` / `nori compact` / `nori restore`): run these with the server stopped: the data file is locked while nori runs, and a second process is refused. Stop, run the command, start again; the window is seconds, and a `-backup-dir` setup leaves a fresh dump behind on the way down. On Fly.io the same flow takes a few minutes and extra steps: [Compacting on Fly.io](#compacting-on-flyio).
  - `nori check`: integrity scan, after an incident or before an upgrade. Read-only; exit 1 means problems (see [configuration.md](configuration.md)).
  - `nori compact`: when the file stays large after heavy deletes; keeps a `.bak` of the old dir and verifies itself.
  - `nori restore`: rebuild from a dump into an empty dir (see Backups below).
  - Want an integrity check without stopping the server? Dump first (`POST /api/backup`), restore the dump into a temp dir, and run `nori check` on that copy: it validates every row and metadata record, though not the live file itself.

### Compacting on Fly.io

bbolt never shrinks; after heavy deletes the file stays at its high-water mark, and `nori compact` reclaims it. On a normal host that is stop, run, start. On Fly the server is a machine attached to a volume, so the compact runs on a temporary machine against the same volume. Budget a few minutes of downtime and pick a moment when nobody is editing.

```sh
APP=<app-name>

fly machines list -a $APP    # machine id, state, volume id
fly volumes list -a $APP     # confirm the volume id
fly status -a $APP           # deployment ref from the Image column

# stop the server: drains, then writes the shutdown dump, so the backup is fresh
fly machine stop <machine-id> -a $APP
fly machine destroy <machine-id> -a $APP --force    # releases the volume

# compact on a one-off machine attached to the volume
fly machines run registry.fly.io/$APP:<deployment-ref> \
  -a $APP --region <region> -v <volume-id>:/data \
  -- compact -data /data/nori

# when it exits (a minute or two), remove it
fly machines list -a $APP                           # get the one-off id
fly machine destroy <one-off-id> -a $APP --force

# bring the server back: fly.toml restores its memory
fly deploy -a $APP --dockerfile Dockerfile.flyio --ha=false \
  --build-arg NORI_VERSION=<release-tag> --build-arg NORI_ARCH=<arch>
```

Three things that trip this up:

- The image ref needs the `registry.fly.io/` prefix; the bare `$APP:deployment-...` form sends fly to Docker Hub.
- Everything after `--` is command args only. The image entrypoint already provides the binary, so write `-- compact -data /data/nori`, not `-- /app/nori compact ...`.
- One-off machines default to 256 MB. Fine for compact; the final `fly deploy` brings back the server with the memory in `fly.toml` (an older `fly.toml` without a `[[vm]]` block needs `fly scale memory 1024` after it).

Compact keeps a safety copy on the volume (`nori.bak-<timestamp>`, a directory copy of the old data dir); delete it with `rm -rf` from a one-off machine in a later maintenance window if disk gets tight. The data lives on the volume, not the machine, so stopping or destroying machines never touches it.

## Backups

Two mechanisms, both safe to use while the server runs:

- **Scheduled dumps**: start the server with `-backup-dir ./backups` and it writes a gzipped dump of every collection on a timer (`-backup-every`, default 24h) and once more on shutdown. Keep the last N files (`-backup-keep`, default 7). Dumps are written 0600 and include users, schema, settings and all data. Need one right away (before a risky change): the Back up now button in the Dashboard's Server strip, or `POST /api/backup`. Each collection is read in its own pass, so a dump during heavy writes is per-collection consistent, not one point in time.
- **Restore**: stop the server, move the old data dir away, then `nori restore -data ./data -dump ./backups/nori-dump-....json.gz`. Restore refuses a data dir that already holds documents, so it can never mix with live data. Last dump time and any failure show in `GET /api/status` (the status line at the top of the Dashboard).

A raw copy of `data.db` is only safe while the server is stopped; use dumps for running servers.

### Offsite copies

Upload every dump (scheduled, Back up now, shutdown) to a bucket, so backups survive losing the volume.

1. **Bucket.** Create one, and a key that can read, write and list it (R2: an API token with Object Read & Write on that bucket). Add a lifecycle rule to expire old dumps; nori never deletes them.
2. **Settings.**
   ```sh
   export NORI_BACKUP_REMOTE='s3://<bucket>?prefix=prod/&endpoint=https://<account>.r2.cloudflarestorage.com&region=auto&use_path_style=true'
   export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...
   export NORI_BACKUP_PASSPHRASE=...   # optional: encrypt dumps
   ```
   On Fly: `NORI_BACKUP_REMOTE` under `[env]` in `fly.toml`, the rest with `fly secrets set`.
3. **Check.** Click Back up now: the Dashboard shows "offsite last just now". Upload errors show there and in `GET /api/status`.

| Storage | `NORI_BACKUP_REMOTE` |
|---|---|
| Cloudflare R2 | `s3://<bucket>?prefix=prod/&endpoint=https://<account>.r2.cloudflarestorage.com&region=auto&use_path_style=true` |
| Backblaze B2 | `s3://<bucket>?prefix=prod/&endpoint=https://s3.<region>.backblazeb2.com&region=<region>&use_path_style=true` |
| AWS S3 | `s3://<bucket>?prefix=prod/&region=<region>` |
| MinIO | `s3://<bucket>?prefix=prod/&endpoint=http://<host>:9000&region=us-east-1&use_path_style=true` |
| A directory | `file:///mnt/backups?prefix=prod/` |

- A failed upload is retried with the next dump.
- Without `-backup-dir`, the local copy is deleted once uploaded.
- More URL options: [gocloud.dev/blob](https://gocloud.dev/howto/blob/).

**Passphrase.** Generate one with `openssl rand -base64 32` and save it in a password manager before using it: without it, encrypted dumps (`.json.gz.age`) can't be read. They also open with the standard `age -d`. After changing it, older dumps still need the old one.

**Restore.** `-remote` defaults to `NORI_BACKUP_REMOTE`.

```sh
nori backups                             # list, newest first
nori restore -data ./data -dump latest   # or a name from the list, or a local file
```
