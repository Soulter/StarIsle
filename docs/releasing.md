# Desktop release process

The GitHub Actions workflow builds x64 packages for Linux, Windows, and macOS. Branch and pull request builds are retained as workflow artifacts for 14 days. A pushed `v*` tag also creates a GitHub Release containing the installers and update metadata. Release-tagged macOS builds must be signed.

## Configure macOS signing

The certificate must be a `Developer ID Application` `.p12`. Add this repository Actions secret:

- `MAC_CSC_LINK`: base64-encoded `.p12` content

If the `.p12` was exported with a password, also add `MAC_CSC_KEY_PASSWORD`. Leave that secret absent when the certificate has no export password.

The certificate uses Apple's Developer ID G2 chain. The tag workflow installs the matching intermediate certificate directly from Apple PKI before importing the signing identity; the pinned SHA-256 fingerprint prevents a stale or unrelated certificate from satisfying the check.

Upload a zipped certificate without writing an extracted private-key file:

```sh
unzip -p /path/to/certificate.zip certificate.p12 \
  | base64 \
  | gh secret set MAC_CSC_LINK --repo Soulter/StarIsle
```

Do not paste certificate material or passwords into source files or workflow YAML.

Signing is enough for Electron to verify and install macOS updates, but public distribution on macOS 10.15+ also requires notarization. To enable the already-supported notarization path, configure all three additional secrets: `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`. If none are set, CI signs without notarizing; if only some are set, it fails instead of silently publishing a partial configuration.

The signing hook submits the app without holding a long-lived connection, records Apple's submission ID, and polls that same submission with retryable short requests. Transient runner or Apple network failures therefore resume instead of creating an incomplete release. After Apple accepts the submission, CI staples and validates the ticket before creating the DMG and update ZIP.

## Publish a release

1. Update the version in both `package.json` and `package-lock.json`:

   ```sh
   npm version 0.2.0 --no-git-tag-version
   ```

2. Commit and push the version change:

   ```sh
   git add package.json package-lock.json
   git commit -m "Prepare v0.2.0"
   git push origin master
   ```

3. Create and push an annotated tag whose version exactly matches `package.json`:

   ```sh
   git tag -a v0.2.0 -m "Knowledge Browser v0.2.0"
   git push origin v0.2.0
   ```

The tag job accepts stable semantic versions (`vMAJOR.MINOR.PATCH`), rejects version mismatches, and is safe to rerun: an existing release has its assets replaced instead of causing the workflow to fail. When all platform builds succeed, it creates the GitHub Release and uploads the AppImage, NSIS installer, DMG, macOS update ZIP, blockmaps, and `latest*.yml` metadata.

## Application updates

Packaged applications check the private `Soulter/StarIsle` GitHub Releases feed shortly after startup and every four hours when a `GH_TOKEN` with repository read access is present in the application's environment.

- Windows (NSIS), Linux (AppImage), and signed macOS builds: the update downloads in the background, then the application asks whether to restart and install it. Linux replacement requires the AppImage file to be writable.
- Unsigned macOS artifacts produced for branches and pull requests cannot install future updates and are for build verification only. Signing secrets are injected only into `v*` tag builds, and a release tag fails when the signing certificate secret is missing.

Because the repository remains private, ordinary end-user installations without `GH_TOKEN` skip automatic update checks. Never embed a personal GitHub token in the application. Do not delete or rename the generated `latest.yml`, `latest-linux.yml`, `latest-mac.yml`, installer, ZIP, or blockmap assets from a release.
