---
title: "Your Own Server (Rust, Go, and Python APIs)"
version: "4.14.0"
updated: "2026-12-31"
tier: 2
---

# Your Own Server (Rust, Go, and Python APIs)

The default host for an API in Rust, [Go](../templates/go-api.md#where-to-run-it), or
[Python](../templates/python-api.md#where-to-run-it). Docker Compose runs the image of the
[template](../templates/rust-api.md#your-own-server), and
[Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) publishes it. The facts on this page were read
on 2026-12-26.

```text
browser ──▶ Cloudflare ◀── tunnel ── API ── SQLite file, in a volume
                         (your server opens no port)
```

If nobody can keep a server up to date, start with [Cloudflare Containers](cloudflare-containers.md), and
write down that reason.

## What it costs

| Part                                   | Today          | Limit                                                                                           | After the limit                                           |
| -------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| A machine that you already have        | $0             | Its CPU, memory, and disk                                                                       | A bigger machine, or Containers                           |
| Or a free one, from Oracle Always Free | $0             | 2 Arm cores and 12 GB of memory                                                                 | A paid machine                                            |
| Cloudflare Tunnel                      | $0             | [1,000 tunnels](https://developers.cloudflare.com/cloudflare-one/account-limits/) in an account | Ask Cloudflare for more                                   |
| A domain that uses Cloudflare          | Paid each year | —                                                                                               | —                                                         |
| Your time                              | —              | System updates, backups, and alerts                                                             | [Containers](cloudflare-containers.md), from US$5 a month |

- **The tunnel needs a domain.** A tunnel without one has a temporary address, only for tests.
  [Workers VPC](https://developers.cloudflare.com/workers-vpc/) lets a Worker reach the tunnel without a
  domain, but it is a beta, so it is [under evaluation](../backlog/under-evaluation.md).
- **Oracle may take back a free server that it calls idle, also when customers use it.** Its
  [rule](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), read on
  2026-12-30: in 7 days, the CPU stays under 20% for 95% of the time, and the network and the memory stay under 20%.
  20% of 12 GB is 2.4 GB, so a small API meets all three. Keep the backups somewhere else, and write down how to
  create the server again.
- **The free server is Arm.** Build the image on the server or with `--platform linux/arm64`. Our CI tests the
  `linux/amd64` image only.

## Publish the API

You need Docker with Compose on the server, and a domain on Cloudflare.

1. Make Docker start with the system. Debian and Ubuntu already do it; other systems need the command:

   ```sh
   sudo systemctl enable docker containerd
   ```

2. In your repository, change the `name` in `compose.yaml`, because two projects with the same name replace each
   other. Add [`deploy.sh`](#deploysh) with the address of your API, and commit both. Then clone the repository on
   the server, and check out the version to publish.
3. In the Cloudflare dashboard, open **Networking > Tunnels** and create a tunnel. Copy its token.
4. On the server, create `tunnel.env` next to `compose.yaml`. Anyone who has the token can run the tunnel, so
   only you may read the file:

   ```sh
   install -m 600 /dev/null tunnel.env
   ```

   Open it in an editor and write `TUNNEL_TOKEN=<token>`. Typed in the terminal, the token would stay in the
   history. Then run `git check-ignore tunnel.env`, which must print the name. If it does not, add `*.env` to
   `.gitignore` and `.dockerignore`.

5. Start the containers:

   ```sh
   docker compose up --detach --build
   ```

6. In the tunnel, add a route of the type **Published application**. Use a hostname such as
   `api.example.com`, and `http://api:8080` as the service.
7. Open `https://api.example.com/health`. Then restart the server, and open it again.
8. Run `./deploy.sh <the same version>`. It proves that the script works, and writes down which version to go back to.
   From now on, publish only with it, or the next deploy that fails goes back to an older version.

The server needs no open port for the API. The tunnel connects from the inside, to port 7844 of
Cloudflare, with the [post-quantum key exchange](../stack/security.md#post-quantum-key-exchange). Close
every other port in the firewall, except the one that you use to manage the server.

## Keep it running

| Work                  | How                                                                                                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Deploy**            | Make a backup, and run `./deploy.sh <new tag>`. The API stops while one container replaces the other, and during a migration                                                                                                 |
| **Go back**           | `./deploy.sh <previous tag>`. That version must still work with the new tables, because a migration is never undone                                                                                                          |
| **Back up**           | SQLite: `docker compose run --rm --no-deps api backup /data/backups` each day, with [a copy in another place](../templates/rust-sqlite.md#make-a-backup). Postgres: [`backup.sh`](#backupsh). Restore one before you need it |
| **Get an alert**      | Let a [monitor](#alerts) open `/health`, and tell it when a backup ends                                                                                                                                                      |
| **Update the system** | Turn on the automatic security updates of the system, and choose when it restarts                                                                                                                                            |
| **Update the tunnel** | Raise the version in `compose.yaml` in your repository, and deploy. Cloudflare supports a version for [one year](https://developers.cloudflare.com/tunnel/downloads/)                                                        |

**Never edit a file of the repository on the server.** Git then refuses the next version: "Your local changes to the
following files would be overwritten by checkout". A setting of this server only, such as a limit of memory, goes
in a new file, `compose.override.yaml`. Docker Compose reads it after `compose.yaml`, and Git leaves it alone. A secret goes
in a file such as `api.env`, and not there.

### `deploy.sh`

`docker compose up` ends well when the new version starts and stops at once, for example without a variable. This
script asks for `/health` through the tunnel, and publishes the previous version again when nothing answers.

```sh
#!/bin/sh
# Publishes a version, such as `./deploy.sh v1.2.0`. When it does not answer, the previous one comes back.
set -eu

# Must answer without a login.
URL=https://api.example.com/health
# It asks again every 3 seconds. A migration must fit in this time.
TRIES=20

publish() {
  # Without --remove-orphans, a worker that only the failed version has would keep running.
  git checkout --quiet "$1" && docker compose up --detach --build --remove-orphans && answers
}

answers() {
  curl --fail --silent --output /dev/null --max-time 5 --retry "$TRIES" --retry-delay 3 --retry-all-errors "$URL"
}

main() {
  cd "$(dirname "$0")"
  # The last version that answered. After a deploy that was interrupted, HEAD is another one.
  previous=$(git rev-parse --verify --quiet refs/deployed || git rev-parse HEAD)
  git fetch --quiet --tags
  if publish "$1"; then
    git update-ref refs/deployed HEAD
    echo "$1 is running."
    exit
  fi
  # Fails too when compose.yaml is not valid.
  docker compose logs --tail 50 api || true
  echo "$1 failed. The previous version comes back." >&2
  publish "$previous" || echo "The previous version does not answer either." >&2
  exit 1
}

# The checkout can change this file, so the shell reads all of it before it starts.
main "$@"
```

Make it executable before you commit it: `chmod +x deploy.sh`. It looks at the API only. Look at the log of a worker
yourself: `docker compose logs worker`. When the connection ends in the middle of a deploy, run it again.

### Alerts

- **The API does not answer:** use a monitor that opens `https://api.example.com/health` from outside. The free plan of
  [Sentry](https://sentry.io/pricing/) has one, and one more for a job that runs at fixed times. Read on 2026-12-28.
- **The server or the tunnel stopped:** the
  [Tunnel Health Alert](https://developers.cloudflare.com/tunnel/observability/#notifications) of Cloudflare says it. It
  does not see an API with errors.
- **The backup failed, or did not run:** create a [Cron monitor](https://docs.sentry.io/product/crons/getting-started/http/)
  in Sentry, and let the script of the backup tell it the result, as [`backup.sh`](#backupsh) does. A failure in a log that
  nobody reads is silent.

One server is one point of failure. When a few minutes offline cost more than the plan, move the API to
[Containers](cloudflare-containers.md) and the data to [Postgres](../stack/databases.md). The image is the
same.

## Postgres on the same server

It costs $0, and you make the copies. Skip this part with SQLite or with a managed Postgres.

1. Write `POSTGRES_PASSWORD=<password>` and `POSTGRES_DB=app` in `db.env`, and
   `DATABASE_URL=postgres://postgres:<password>@db:5432/app` in `api.env`. Create both files as you created
   `tunnel.env`. Make the password with `openssl rand -hex 32`, because other characters can break an address. The API reads
   `api.env` after the change to `compose.yaml` on the page of your template: [Rust](../templates/rust-postgres.md#change-composeyaml),
   [Go](../templates/go-api.md#where-to-run-it), or [Python](../templates/python-api.md#where-to-run-it).
2. This network has no TLS, and only the containers of the project reach it. Add the host `db` to the private hosts of
   your template: [Rust](../templates/rust-postgres.md#the-address-of-the-database),
   [Go](../templates/go-postgres.md#the-address-of-the-database) or
   [Python](../templates/python-postgres.md#the-address-of-the-database).
3. In your repository, make the change below, add `backup.sh`, and commit both.

### Change `compose.yaml`

```diff
+volumes:
+  db:
+
 services:
@@
     build: .
     restart: unless-stopped
+    depends_on: { db: { condition: service_healthy } }
@@
+  # No port is open here either.
+  db:
+    # For pgvector: pgvector/pgvector:0.8.7-pg18
+    image: postgres:18
+    restart: unless-stopped
+    env_file: db.env
+    volumes:
+      - db:/var/lib/postgresql
+    healthcheck:
+      # With the address, because the first start also has a short one that only listens on a socket.
+      test: pg_isready --host 127.0.0.1 --username postgres
+      interval: 2s
+      retries: 30
+    logging:
+      options: { max-size: 10m, max-file: "5" }
+
   tunnel:
```

- Keep the 18: another major version cannot read the files of this one.
- `depends_on` can appear only once in a service. With the [agent records](../templates/rust-agent-records.md#change-composeyaml), put
  `db` and `migrate` in the same one, and give `migrate` its own `depends_on` for `db`.

### `backup.sh`

It writes a copy while the API runs, and moves it to R2. Create `r2.env` as in the
[SQLite template](../templates/rust-sqlite.md#make-a-backup), and the monitor as in [Alerts](#alerts).

```sh
#!/bin/sh
# Copies the database to another place, and tells the monitor how it ended.
set -eu
umask 077

MONITOR=https://o1.ingest.sentry.io/api/2/cron/backup/public-key/
BUCKET=r2:my-backups/api
# Outside the repository, or the next image would contain the data.
COPIES=$HOME/backups/api
COPY=$COPIES/$(date -u +%Y%m%dT%H%M%SZ)

finish() {
  result=$?
  rm -f "$COPY.part"
  # Copies that cannot leave the server must not fill its disk.
  find "$COPIES" -type f -mtime +7 -delete || true
  if [ "$result" -eq 0 ]; then status=ok; else status=error; fi
  curl --fail --silent --show-error --output /dev/null --max-time 10 --retry 3 "$MONITOR?status=$status"
}

cd "$(dirname "$0")"
mkdir -p "$COPIES"
trap finish EXIT
docker compose exec -T db pg_dump --username postgres --format custom app >"$COPY.part"
mv "$COPY.part" "$COPY.dump"
# Without the limits, rclone tries for many minutes before it says that the other place does not answer.
docker run --rm --user "$(id -u):$(id -g)" --volume "$COPIES:/copies" --env-file r2.env rclone/rclone:1.76.1 \
  move /copies "$BUCKET" --include '*.dump' --contimeout 10s --low-level-retries 3 --retries 1
```

Run `chmod +x backup.sh`, start it once by hand, and then every day, for example with cron. In R2, add a
[lifecycle rule](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) that deletes old copies.

### Restore a copy

Do it once before you need it, on another machine. The same commands work on this server and on a new one, where you
first follow the steps 1, 2, and 4 of [Publish the API](#publish-the-api), and create `db.env`, `api.env`, and `r2.env`. Before you
start:

- **In a rehearsal, never use the token of the real tunnel, or the keys of the real services.** Cloudflare sends customers to
  [every server that has the token](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/tunnel-availability/).
  Write `TUNNEL_TOKEN=none` in `tunnel.env`.
- **When a new server takes the place of an old one that still works,** make a last copy there. First stop what writes, with
  `docker compose stop tunnel api`, and the worker if you have one. Then run `./backup.sh`, and `docker compose stop`.
- **Turn the daily backup off,** because it would copy the empty database. Turn it on again at the end.

1. Bring the copy back, to a folder that `backup.sh` does not use:

   ```sh
   mkdir -p "$HOME/restore"
   docker run --rm --user "$(id -u):$(id -g)" --volume "$HOME/restore:/copies" --env-file r2.env rclone/rclone:1.76.1 \
     copy r2:my-backups/api/20261228T030000Z.dump /copies
   ```

2. Stop everything, because a worker that uses the database keeps its name. Then put an empty database in the place of the
   old one, which stays with another name:

   ```sh
   docker compose stop
   docker compose up --detach --wait db
   docker compose exec -T db psql --username postgres --command 'alter database app rename to app_before'
   docker compose exec -T db createdb --username postgres app
   ```

3. A copy has no users. When your migrations create one, such as `app` for the
   [agent records](../stack/agent-records.md), create it before the restore:

   ```sh
   docker compose exec -T db createuser --username postgres app
   ```

   On the same server the user exists already, and the command says so. On a new one, give it the password that `api.env` has:
   run `docker compose exec db psql --username postgres app`, and type `\password app`.

4. Restore, and start the API alone. An error stops the command, and the database stays empty:

   ```sh
   docker compose exec -T db pg_restore --username postgres --dbname app --single-transaction \
     <"$HOME/restore/20261228T030000Z.dump"
   docker compose up --detach api
   ```

5. Look at the data, for example with `docker compose exec db psql --username postgres app`. A rehearsal ends here. On a real
   server, start the rest with `docker compose up --detach`, and look at the application too.
6. Delete the old database and the copy:

   ```sh
   docker compose exec -T db dropdb --username postgres app_before
   rm "$HOME/restore/20261228T030000Z.dump"
   ```

## With a React app

The web app stays on Workers static assets, and its Worker sends `/api/*` to the tunnel. See
[React and Rust in one repository](../templates/react-rust.md#deploy).

## What we tested

CI starts the API with `compose.yaml`, in Rust and in Go. With SQLite, it also starts the worker, makes a backup, replaces the
containers, and reads the data again.

It also runs `deploy.sh`, `backup.sh`, and the commands to restore, with a small web server in the place of the API and a local
S3 server in the place of R2. It publishes versions that do not start, stops the database in the middle of a copy, turns the
other place off, and restores on a new server. We have not tested the tunnel, R2, or the monitors with a real account.
