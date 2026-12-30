# Stable Image Layout and Loading in Rich-Text Content

Status: DONE

## Problem

Attachment rows currently store the image bytes, MIME type and filename, but no
intrinsic width or height. The rich-text editor inserts attachment images as
`<img src="…">` without dimension attributes. The browser therefore cannot
reserve the image's final space while the bytes are loading. When the image is
decoded, later content can move and make a project page or description appear
to blink.

A gated browser test using a Rhodos-named fixture reproduced this behavior:
the description text rendered while the image response was held, but the next
heading moved from approximately y=355 to y=868 after the image loaded. The
fixture is synthetic; it does not measure the user's stored Rhodos project.

## Goal

Keep rich-text content readable while images load and prevent image decoding
from moving surrounding content. Preserve the current progressive display of
text. Do not hold an entire page or description blank while waiting for every
image.

## Scope

- Determine and persist intrinsic image dimensions when an attachment is
  uploaded. Validate dimensions and keep existing API clients compatible.
- Store dimensions with attachment metadata and return them from upload
  responses. Use the dimensions in inserted image markup so the browser can
  reserve the correct aspect ratio before fetching the image.
- Cover paste, file drop and screenshot insertion paths, along with images
  inserted through other rich-text upload flows.
- Define a safe compatibility path for existing attachments with no stored
  dimensions, including a backfill or lazy repair strategy. Do not guess an
  aspect ratio that changes the displayed image.
- Give an image that is still loading a stable, local loading treatment within
  its reserved area. Keep text and other already-rendered content available.
- Measure page/description readiness, image decode completion and layout
  movement in a deterministic browser test with a gated attachment response.
  Avoid machine-specific absolute timing assertions; assert ordering and
  geometry stability instead.
- Check whether waiting for all images before showing a page improves the
  experience. Prefer per-image readiness unless measurements show that a
  bounded page-level wait is both faster to perceive and does not hide usable
  text.

## Acceptance criteria

- [x] New image attachments persist valid intrinsic width and height, and
      older API clients that omit dimensions still upload successfully.
- [x] Newly inserted images retain their correct aspect ratio and reserve
      their final layout space before image bytes finish loading.
- [x] Existing images without dimensions have a documented and tested path
      that avoids guessed proportions and prevents repeated layout jumps.
- [x] A delayed image does not block surrounding text from becoming visible;
      completing image decode does not move later content beyond the agreed
      sub-pixel/layout tolerance.
- [x] The loading treatment is limited to the image area, clears on successful
      load, and handles a missing or failed attachment without hiding text.
- [x] Targeted browser tests cover project descriptions and project pages,
      and a persistence/API test verifies dimensions survive upload and read.
- [x] The focused performance test reports readiness and geometry diagnostics
      without relying on fixed wall-clock thresholds.

## Implementation notes

- Inspect image dimension handling for PNG, JPEG, GIF, WebP and SVG before
  choosing whether dimensions come from browser upload metadata, a server-side
  parser, or both. Treat client-supplied values as untrusted and reject
  unreasonable dimensions.
- Consider the migration cost for existing attachment bytes and databases
  with large image collections before selecting eager backfill.
- Do not add a page-wide loading gate merely to conceal layout movement; that
  trades a visible jump for an initially blank or delayed page.

## Verification

- [x] Targeted attachment API/repository persistence test.
- [x] Targeted editor insertion and delayed-image E2E tests.
- [x] Architecture checks and relevant browser tests.
- [x] Review image failure behavior, accessibility, and layout in light and
      dark themes.

## Completed implementation

- Schema migration `025_attachment_image_dimensions` stores bounded intrinsic
  dimensions and backfills readable legacy attachments plus their rich-text
  image tags. Unreadable/unsupported image bytes keep dimensions unset; no
  aspect ratio is guessed. The backfill processes attachment rows in batches
  and only visits image tags whose attachment ID exists in the measured map.
- Upload metadata includes parsed dimensions when available. Existing clients
  remain compatible; invalid or unreasonably large parsed dimensions are
  rejected before storage. EXIF orientations that rotate JPEGs swap the
  reported width and height so the browser reserves the displayed ratio.
- All rich-text image-upload paths use the returned dimensions in their image
  markup. Existing image tags with stored binary metadata were repaired by the
  migration.
- The editor marks each pending image with a local loading background and
  `aria-busy`, clears it after load, and shows a subtle failed-image outline on
  errors. Runtime markers are removed from serialized rich text; text is never
  gated on image loading.
- The Rhodos-named browser fixture reports content readiness and image decode
  timing as diagnostics and checks the following heading stays within one CSS
  pixel. Tests also cover project-description migration, failed image state,
  API persistence/readback, and screenshot insertion.

## Verification performed

- `node --test --test-concurrency=1 tests/image-dimensions-migration.unit.test.js tests/attachment-repository.unit.test.js tests/api.attachments.test.js tests/api.version.test.js` — 8 passed.
- Targeted Electron E2E: project-description legacy image and gated project-page layout — 2 passed.
- Targeted Electron E2E: editor undo/redo and screenshot insertion — 1 passed.
- `node --test tests/architecture.test.js` — 7 passed after extracting focused tests; `git diff --check` passed.
