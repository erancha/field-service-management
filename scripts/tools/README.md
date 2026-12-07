# Tools

Hands-on tools, run from any directory against the Compose stack; `--ec2` as the first argument
acts on the stack's EC2 instance. Each prints its full usage with `--help`.

- `sql-helper.sh [--ec2]` — psql on the stack's database: a shell, `-c`, a SQL file, row counts
  and rows of every table.
- `data-helper.sh` — backs up and restores the database and the photo store together
  (`[--ec2] --backup [<dir>]`, `[--ec2] --restore <dir> [--yes]`), and clones them between this
  machine and the instance (`--clone-to-local`, `--clone-to-ec2`).
- `demo-fixture.sh [--customer <email>] [--photo <file>] [--yes]` — records the playable demo's
  fixture (`frontend/src/demo/fixture.json`, and the photo's `fixture-photo.jpg`) from the local
  stack: one real chat with one customer photo and one real booking in the technician's Google
  Calendar (`--photo` defaults to
  `samples/photos/bruno-vpl-residential-platform-lift.jpg`), scrubbed of real names, addresses
  and emails; asks first.
- `production.sh` — takes the stack out of production on EC2 and puts it back, data included
  (`--down [--yes]`, `--up [<dir>]`), and keeps the GitHub repo's About in step (`--about`): the
  "🌐 In production 🌐" mark and the website only while the stack is deployed.
- `lock.sh` — recompiles `backend/requirements.txt` inside the Dockerfile's Python image; run it
  after editing the dependency list.
- `release.sh [--minor|--major]` — tags the next version and pushes the tag, which the CI
  workflow publishes as a GitHub Release once the tests pass.

Back to the [README](../../README.md).
