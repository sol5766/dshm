# QA identity swap

Builds installed on this machine for device QA carry an explicit QA bundle
name, because the shipping `com.dshm.dshclient` identity cannot be side-loaded
here. These two scripts swap and restore that identity.

> **R63-1 safety rule — read before running apply**
>
> - `apply.mjs` no longer hardcodes or defaults to any verification bundle.
>   The old default (`com.dshm.dshmstartupqa`) has been removed. You MUST pass
>   an explicit QA bundle via `DSHM_QA_BUNDLE=<bundle>` or `--bundle <bundle>`.
> - **Before applying, confirm the bundle name does not belong to any other
>   verification package of the user** (no duplicate/overlapping package on
>   the device or in other tooling). Use a real, unique QA bundle dedicated to
>   this swap. Installing with `hdc install -r` over a package name that
>   belongs to someone else's verification build will overwrite that package.
> - Missing, empty, malformed bundles and the shipping `com.dshm.dshclient`
>   are rejected with a non-zero exit before any file is written.
> - `apply.mjs` refuses to run if `tools/qa-identity/backup/` already exists
>   (a previous apply was not restored). It will **not** delete the old
>   backup; run `restore.mjs` first and confirm the tree is back to the
>   shipping identity.
> - Always run `restore.mjs` after the QA build/install. Never commit the
>   applied state.
> - **If a user's verification package was overwritten**, recovering it
>   requires that package's **original artifact** (the original `.hap`/`.app`
>   from its owner). Do not install or overwrite it with some other build to
>   "fix" it; get the original artifact and reinstall it deliberately.

## Usage

```sh
# 1. Confirm the QA bundle is unique and not used by any other verification package.
export DSHM_QA_BUNDLE=<your.unique.qa.bundle>   # PowerShell: $env:DSHM_QA_BUNDLE = '<your.unique.qa.bundle>'
node tools/qa-identity/apply.mjs               # or: node tools/qa-identity/apply.mjs --bundle <your.unique.qa.bundle>
# Build the product matching the connected device, then restore even if the build fails.
devecocli build --product tablet --build-mode debug
node tools/qa-identity/restore.mjs
```

For the native tablet workbench, the HAP module is `entry` so that existing
QA data stays in its original directory. The `tablet` product takes its
device type, permissions and abilities from `tablet/src/main/module.json5`.
The PC product is `default`. The phone product and module are both `phone`.
Do not install the PC HAP on a tablet.

After a successful tablet build, check the signed package before updating
the intended QA device. The installer verifies the HAP identity and uses
the HSP from the matching product.

```sh
node tools/update-device.mjs --check-only --hap entry/build/tablet/outputs/default/entry-default-signed.hap
node tools/update-device.mjs --target <device> --skip-build --hap entry/build/tablet/outputs/default/entry-default-signed.hap --hsp hostruntime/build/tablet/outputs/default/hostruntime-default-signed.hsp
```

`--bundle <name>` / `--bundle=<name>` and `DSHM_QA_BUNDLE` are equivalent; if
both are given they must match. The bundle must be dot-separated, at least two
segments, each starting with a letter and containing only letters, digits and
underscores (e.g. `com.example.qa`), at most 127 characters, and must not be
`com.dshm.dshclient`.

`apply.mjs` backs the eight touched files up under `tools/qa-identity/backup/`
with a sha256 manifest. Both `qa-signing.json` and every target file are read
and validated before the first write, so a rejected invocation leaves the
working tree untouched.

`restore.mjs` first verifies every backup file against the manifest
("backup drift") and only then writes the files back and removes the backup;
a drifted backup aborts without partially restoring and keeps the backup on
disk. Always run restore before committing.

The eight files are the two global identity files (`AppScope/app.json5`,
`build-profile.json5`) plus the `agent_config.json` / `shortcuts_config.json`
profile of every shell (`entry`, `phone`, `tablet`). The phone and tablet
profiles embed `bundleName` in their agent card and shortcut `wants`; since
R22-4 they are swapped with the rest, so QA builds no longer point those cards
or shortcuts at the shipping `com.dshm.dshclient`. Only those profile JSON
files are touched — no application source or module manifest is modified, and
`restore.mjs` rolls all eight back from the manifest.

## Where the signing block comes from

`qa-signing.json` is machine specific (absolute paths under `~/.ohos/config`
and DevEco-encrypted passwords), so it is not committed. `apply.mjs` requires
it to exist and be valid JSON before it writes anything. Generate the local
signing material with `devecocli signature generate --type debug`, then copy
its `certpath` / `keyPassword` / `profile` / `storeFile` / `storePassword`
into `tools/qa-identity/qa-signing.json` before running `apply.mjs`.

Do not hand-write `signingConfigs`: the passwords are DevEco-encrypted and only
match the material `signature generate` just produced.

## Guard self-test

```sh
node tools/check-qa-identity-guard-r63.mjs --self-test
```

Runs static guard checks plus isolated temporary-directory simulations
(missing/invalid/shipping bundle, existing backup, valid env and CLI bundle,
backup drift, restore). It never writes the real working tree, never runs
apply/restore on real identity files, and never touches a device.