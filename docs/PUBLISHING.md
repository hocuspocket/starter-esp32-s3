# Publish your fork

Fork the starter into your GitHub account. Your games stay in your repository.
GitHub Pages serves the browser player and your firmware downloads.

This publisher is prepared locally. Before its first public use, the maintainer
must replace the `@v0` bootstrap reference in `publish.yml` with the first
released version. The ESP-IDF image is already pinned by digest.

## The two settings

1. Open your fork on GitHub. Click **Actions** under the repository name. If
   GitHub shows the fork warning, click **I understand my workflows, go ahead
   and enable them**. If Actions already shows workflows, this step is done.
2. Click **Settings**, then **Pages** in the sidebar. Under **Build and
   deployment**, set **Source** to **GitHub Actions**. Keep the supplied
   workflow. You do not need to choose a template.

To publish now, open **Actions**, select **Publish**, click **Run workflow**,
choose `main`, and click **Run workflow** again. Later pushes to `main` publish
again. If you renamed your default branch, change the `branches` entry in
`.github/workflows/publish.yml` to match it. That edit changes your fork's console
digest. Run `node tools/console-digest.js --write` to record the new digest.
A fork whose digest differs from a released console's is not on a released console.

The completed deployment links to your site. Unless you set a custom domain,
its address is `https://<your-account>.github.io/<your-repository>/`.
For a repository named `<your-account>.github.io`, it is
`https://<your-account>.github.io/`.

The player loads the games listed in `hocus.json`. The **Firmware downloads**
link opens a separate manifest for each board. Both boards use an ESP32-S3,
but their wiring differs. Choose the board you own. The downloads are your
fork's builds, not a verified build from the catalogue.

There is no browser Install button yet. ESP Web Tools must first be vendored
at a pinned version with its hash. Its documentation also requires preparing
ESP-IDF images for the flash settings; the part manifests alone do not prove
that a board can be flashed. Browser installation and the check of every byte
before writing it belong to the install work. No script is loaded from a CDN.

## When publishing stops

| What you see | What to do |
|---|---|
| No run appears | Open Actions and enable workflows as above. A disabled workflow cannot start or print a log. Then run Publish. |
| `Pages is missing or inaccessible` | Set Settings > Pages > Build and deployment > Source to GitHub Actions. If it is already set, check that repository and organisation policy allow Pages. The workflow cannot distinguish those policies from a missing site. |
| `Pages uses a branch` | Change that same Source setting to GitHub Actions, then re-run Publish. |
| The reusable workflow cannot be found | Check the released tag in `publish.yml`. `v0` is a bootstrap marker, not a release promised to exist. |
| The container image cannot be pulled | The ESP-IDF image is pinned by its digest in the organisation's workflow. If that digest has gone from Docker Hub, the maintainer pins a current one. Report it in the starter's tracker. |
| A game does not compile, or a golden differs | Read the named game and line in the log. Follow [Building firmware](BUILDING-FIRMWARE.md). Publishing stops until the checks pass. |
| `hash mismatch` or `archive hash mismatch` | A file differs from the build's record. Do not bless it. Re-run the build and investigate if it repeats. |
| `built partition table differs` or `firmware exceeds its partition` | The firmware metadata or size is wrong. Rebuild from the matching partition table and fix the size before publishing. |
| The deploy job waits for approval or rejects the branch | Check Settings > Environments > github-pages. Its protection rules must permit your publishing branch. |
| `output directory must be empty` | Use a new output directory. The builder refuses to overwrite existing files. |

## Build the files on your computer

From the repository root:

```sh
npm run build-site -- --out "$(mktemp -d)"
node tools/build-site.js --out "$(mktemp -d)" \
  --firmware firmware/build-es3n28p --firmware firmware/build-devkitc
```

Omit `--out` to use `_site/`. It must be empty or absent. The builder puts a
self-ignoring `.gitignore` inside `_site/`, so ordinary Git adds skip it.
Never force-add generated output. The publisher uploads an artifact instead.

`--firmware` reads existing builds; it does not compile them. The directory
must be named `build-es3n28p`, `build-devkitc`, `es3n28p` or `devkitc`.
Offsets come from that build's `flasher_args.json`. The builder checks each
part against the built binary partition table and `partitions.csv`, including
each partition's type and subtype. It verifies the table's MD5 entry. The
table offset must match `CONFIG_PARTITION_TABLE_OFFSET` in the project's
`firmware/sdkconfig.defaults`, then the board's defaults, in build order.
When neither sets it, the expected offset is ESP-IDF's default, `0x8000`.
`SHA256SUMS` lists the output files. The log prints their hashes, including
the hash file's own hash. `--verify-firmware <output>` checks a package again.

The site contains the player, runtime, game scripts, game audio when present,
local fonts when present, distribution notices and hashes. It leaves out the
compiler, development dependencies, recordings and host tests.

Firmware and site build jobs install with `npm ci --omit=dev --ignore-scripts`
and call `node tools/...` directly. Acorn is a build dependency. Playwright
stays in `devDependencies` and runs only in separate test jobs with the full
install. Those jobs must pass before release or deployment.

## Maintainer releases

`firmware.yml` runs release-please on `main` in the upstream starter only.
Conventional commits produce a release pull request. The Node release strategy
updates the package version; the JSON updater keeps `hocus.json`'s
`starter_version` in step. The starting version is `0.1.0`.

Allow Actions to create pull requests in the repository's Actions settings.
Enable immutable releases in the repository settings before the first release.
The workflow creates a draft, builds both boards, tests their packages, verifies
the recorded hashes, attests the archives, attaches the bundle and publishes.
Only the final job has an identity token. It checks out no code, installs
nothing and restores no cache. A manual **Firmware release** run is a dry run:
it builds and verifies both packages. The job with write permissions is skipped.

Release-please uses the repository token. Its release event does not trigger
a second workflow, so the downstream jobs run in the same workflow. Its release
pull requests may also need a maintainer action to start required checks.
If a release job fails, re-run the failed jobs on that run before making another
release. Keep the draft unpublished until its assets have passed.

## Sources checked on 2026-12-01

- [npm ci](https://docs.npmjs.com/cli/v10/commands/npm-ci/): omitted dependencies are "not physically installed on disk"; mismatched dependency requirements cause "an error, instead of updating the package lock". This lets the digest omit the mirrored root lockfile entry while retaining `package.json`.
- [npm install](https://docs.npmjs.com/cli/v10/commands/npm-install/): `--package-lock-only` will "only update the `package-lock.json`". The lockfile was normalised with scripts off using the Node version in `.devcontainer/.nvmrc`.
- [ESP-IDF 6.0.2 partition tables](https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-guides/partition-tables.html): "An MD5 checksum" is "appended after the table data". The default table offset is `0x8000`. The [versioned generator](https://github.com/espressif/esp-idf/blob/v6.0.2/components/partition_table/gen_esp32part.py) defines the checksum record: `EB EB`, fourteen `FF` bytes, then MD5 of the preceding partition records. It also defines the type and subtype names used by the checker.
- [ESP32-S3 bootloader](https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-guides/bootloader.html): "located at the address 0x0". The [partition table offset](https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32s3/api-reference/kconfig-reference.html#config-partition-table-offset) "must be a multiple of 0x1000".
- [Node version file](https://github.com/actions/setup-node/blob/v7.1.0/docs/advanced-usage.md#node-version-file): "accepts a path to a file containing the version of Node.js". All builds use `.devcontainer/.nvmrc`.
- [Job conditions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions): "prevent a job from running unless a condition is met".
- [Component lockfile](https://docs.espressif.com/projects/idf-component-manager/en/latest/reference/dependencies_lock.html): "contains the exact versions of the components selected during dependency resolution".
- [GitHub Pages settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site): "under 'Source', select GitHub Actions".
- [GitHub Pages addresses](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages): the table gives `http(s)://<owner>.github.io/<repositoryname>` for project sites.
- [Workflow controls](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows): "Enable the workflow first to re-run it." The fresh-fork button wording still needs a check on a real fork.
- [ESP Web Tools](https://esphome.github.io/esp-web-tools/): "ESP Web Tools is not able to do this on the fly" refers to patching flash settings. Its [manifest example](https://github.com/esphome/esp-web-tools/blob/main/README.md) specifies the fields used here.
- [release-please](https://github.com/googleapis/release-please-action#github-credentials): "workflows normally triggered by `release.created` events will also not run."
- [Release management](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository): "create releases as drafts first, attach all assets, and then publish".

Built with GPT-6 in Codex. Local checks and publication checks are separate:
this guide does not claim that a fresh fork or a board has been tested yet.
