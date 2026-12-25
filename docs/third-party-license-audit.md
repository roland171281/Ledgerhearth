# Third-party license audit

Audit date: 2026-12-25. This records the scope and follow-up work; it is not a
guarantee that all rights have been identified.

## Inventory and evidence

- ScanCode Toolkit 33.0.0 was run on a snapshot of Git-tracked project files,
  plus the newly added project `LICENSE`. Ignored data, local dependencies,
  old build outputs, and Git history were not part of that source scan.
- A separate clean `npm ci --omit=dev --ignore-scripts` installation from the
  lockfile contained 109 packages. Each installed package had a license file
  or a license section in its README. Development dependencies and base-image
  components need separate review when they are distributed.
- Mermaid 11.17.2 and svg-pan-zoom 3.6.2 browser files were compared against
  their npm release tarballs and matched byte for byte. Mermaid's upstream
  release lockfile was used to collect license texts for its runtime dependency
  closure; this conservative list may include packages absent from the bundle.
- The KaTeX TTF, WOFF and WOFF2 font metadata identifies SIL OFL 1.1. Copyright
  and reserved-name notices from the TTF files and the license text are included
  in `public/vendor/katex/FONT-LICENSE.txt`.
- An isolated Windows build was inspected for project, vendor, Electron and
  Chromium license files. A Podman image build was inspected for project,
  vendor and Node.js license files.

## Before each release

Review changes to the lockfile, vendored assets, base images, desktop runtime,
and the generated release artifacts. Update the notices when versions or
contents change. In particular, Mermaid's build may embed material beyond the
runtime dependency closure; its bundled notices and build inputs still need
review if the bundle is replaced. OS packages in the container base image and
the rights to copied code, images, names, and outside contributions have not
been exhaustively verified by this scan.
