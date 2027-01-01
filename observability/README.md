# Logging and Grafana Loki

The backend emits JSON lines to stdout/stderr and, by default, to daily files in `logs/`. All events go to `application-YYYY-MM-DD.log`. Error and fatal events also go to `error-YYYY-MM-DD.log`. Warnings remain in the application log. Files are ignored by Git.

## Local setup

Run the backend from its repository root as usual. Then, from the same directory, with Docker Desktop running:

```powershell
docker compose -f observability/compose.yaml up -d
```

Open http://localhost:3001, sign in as `admin` with the local-only password `daybook-local-only` (or set `GRAFANA_ADMIN_PASSWORD` before first startup). In Explore select Loki and query:

```logql
{job="daybook-backend", level="error"}
```

For all events use `{job="daybook-backend"}`. Alloy tails only application files to avoid duplicate error entries. Loki retains logs for seven days in this local configuration. Local application files require a separate retention policy.

```powershell
docker compose -f observability/compose.yaml logs alloy loki
docker compose -f observability/compose.yaml down
```

## Configuration

- `LOG_DIRECTORY` sets the file directory relative to the backend working directory, or accepts an absolute path. If changed, update the Compose mount.
- `LOG_FILES_ENABLED=false` disables local files.
- `LOG_DEBUG_ENABLED=true` enables debug and verbose events. Keep disabled in production.
- Request logs contain route templates, status and duration. Request bodies, query strings and headers are excluded. Avoid passing private content to the logger. Credential redaction is best effort.

## Production

The Compose stack is for local development. In production ship JSON stdout/stderr with Alloy or the platform log collector to a secured Loki deployment or Grafana Cloud. Configure TLS, authentication, tenant isolation, restricted Grafana access, retention, disk limits and alerting. Keep credentials in a secret manager. If local files are enabled, provision a writable protected directory and configure external cleanup/rotation. Prefer disabling files for ephemeral containers. Avoid sending journal text, prompts, credentials or personal identifiers to logs. Review existing log call sites before enabling external collection.

Use a staging environment to generate a controlled error, verify both the error file and the Loki query, then verify access restrictions and retention. Monitor collector delivery failures and application disk usage.
