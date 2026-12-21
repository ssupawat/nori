# Deploy nori to Fly.io (for coding agents)

1. Install flyctl if missing, then `fly auth login` and wait for the user to finish signing in.
2. Ask the user for an app name and a region.
3. Get the latest release tag `$TAG` of ssupawat/nori, and download `Dockerfile.flyio` and `fly.toml.example` (as `fly.toml`) from that tag. In `fly.toml` set `app` and `primary_region`; if it has no `[[vm]]` block, add `[[vm]] memory = "1gb"`.
4. Run:
   ```sh
   fly apps create <name>
   fly volumes create nori_data --size 1 --region <region> -a <name> -y
   fly secrets set ADMIN_PASS='<8+ chars, ask the user or generate>' -a <name> --stage
   fly deploy --dockerfile Dockerfile.flyio --build-arg NORI_VERSION=$TAG --ha=false
   ```
   Always use `--ha=false`: nori runs on one machine with one volume.
5. Check `https://<name>.fly.dev/api/health`, then give the user the URL, username `admin` and the password.

To upgrade, rerun the deploy with the new tag. More: [deploy.md](deploy.md).
