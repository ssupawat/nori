# Deploy nori to Fly.io: instructions for a coding agent

You are a coding agent (Claude Code, Cursor, Codex or similar) and your user asked you to deploy nori for them. Follow these steps in order. They put the latest release of nori on Fly.io: one machine, one volume, HTTPS, scheduled backups. No clone and no build toolchain are needed: Fly builds a small image that downloads the checksum-verified release binary.

Your user may not be technical. Explain each step in one plain sentence before you run it, and stop to ask whenever a step says so.

## 1. Install flyctl

Check with `fly version`. If it is missing:

- macOS: `brew install flyctl`, or `curl -L https://fly.io/install.sh | sh`
- Linux: `curl -L https://fly.io/install.sh | sh`
- Windows (PowerShell): `iwr https://fly.io/install.ps1 -useb | iex`

The install script puts `fly` in `~/.fly/bin`; add it to `PATH` for this shell if `fly version` still fails.

## 2. Sign in

Run `fly auth whoami`. If it fails, run `fly auth login`: it opens a browser. Ask your user to sign in or sign up there and tell you when they are done. A new Fly account asks for a payment method before it can create apps; nori on Fly costs a few dollars a month (see https://fly.io/docs/about/pricing/). Do not continue until `fly auth whoami` prints their account.

## 3. Ask your user two things

- **App name.** It becomes the address `https://<name>.fly.dev`. Lowercase letters, digits and dashes, unique across Fly, for example `acme-nori`.
- **Region.** The one closest to where the team works. Run `fly platform regions` and suggest one (Singapore is `sin`).

## 4. Prepare a folder

```sh
TAG=$(curl -fsSL https://api.github.com/repos/ssupawat/nori/releases/latest | grep -m1 '"tag_name"' | cut -d '"' -f4)
mkdir -p nori-fly && cd nori-fly
curl -fsSLO "https://raw.githubusercontent.com/ssupawat/nori/$TAG/Dockerfile.flyio"
curl -fsSL -o fly.toml "https://raw.githubusercontent.com/ssupawat/nori/$TAG/fly.toml.example"
```

Edit `fly.toml`: set `app` to the app name and `primary_region` to the region. Then append this block, which gives the machine the 1 GB that `GOMEMLIMIT` in the file assumes:

```toml
[[vm]]
  memory = "1gb"
  cpu_kind = "shared"
  cpus = 1
```

Keep this folder: upgrades run from it (step 8).

## 5. Create the app, the volume and the admin password

```sh
fly apps create <name>
fly volumes create nori_data --size 1 --region <region> -a <name> -y
```

nori needs an admin password on its first start, 8 characters or more. Ask your user whether they want to choose one or have you generate one (`openssl rand -base64 18`). Set it without printing it in logs:

```sh
fly secrets set ADMIN_PASS='<password>' -a <name> --stage
```

## 6. Deploy

```sh
fly deploy --dockerfile Dockerfile.flyio --build-arg NORI_VERSION=$TAG --ha=false
```

Use `--ha=false` every time. nori is one process over one file: a second machine cannot share the volume. If the machines are arm64, add `--build-arg NORI_ARCH=arm64`.

## 7. Check and hand over

```sh
curl -fsS https://<name>.fly.dev/api/health
```

When it answers, tell your user:

- the address: `https://<name>.fly.dev`
- the username `admin` and the password (once; ask them to keep it in a password manager)
- next: sign in, then import an .xlsx in the dashboard (no file at hand: the dashboard offers a sample)
- the machine stops when idle and wakes on the next request, which takes a second or two

If something failed, `fly logs -a <name>` shows why. A missing `ADMIN_PASS` and a missing volume are the usual causes.

## 8. Later: upgrade

From the same folder, set `TAG` to the new release as in step 4 and run the step 6 deploy again. Stopping the old machine writes a backup to the volume first; data carries over with no migration step.

## Going further

Day-2 operations, offsite backups and maintenance: https://github.com/ssupawat/nori/blob/main/docs/deploy.md. To build tools on the new backend, the server describes its own API at `https://<name>.fly.dev/llms.txt`; an admin can create a key with the **builder** role for you, which reads the schema but never the data.
