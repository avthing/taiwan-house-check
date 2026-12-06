## Purpose

A shared Taipei map establishes the basemap, data delivery and Git-based release workflow used by every layer.

## ADDED Requirements

### Requirement: Taipei basemap browsing

The map SHALL open on Taipei City and support pan and zoom. It SHALL use a self-hosted Taipei PMTiles basemap with OpenStreetMap attribution when a free and authorized cut is available.

#### Scenario: Map opens on Taipei

- **WHEN** a visitor opens the map with a valid basemap and zooms within Taipei
- **THEN** the view updates and keeps attribution visible

#### Scenario: Basemap is unavailable

- **WHEN** no authorized free basemap can be served
- **THEN** the Taipei map frame and navigation remain visible with an availability message

### Requirement: Layer delivery and metadata

The Worker SHALL select a release only from the deployed Git-tracked release.json and serve immutable objects under its R2 releases/<id>/ prefix. Every layer SHALL use the shared manifest schema with id, dataUrl, status, reason, usageNotice, coverage, importedAt, serviceType and sources. Each listed source SHALL identify its name, URL, license, source update date and version or state which values are unknown. The status enum SHALL be available, degraded, unavailable or unknown. A non-available status SHALL have a reason.

#### Scenario: Published release resolves

- **WHEN** a client loads the manifest and requests a valid byte range for PMTiles in the current release
- **THEN** the API returns the release ID, layer metadata and same-release paths, and the object endpoint responds with 206 and a matching Content-Range

#### Scenario: Different release or malformed range is rejected

- **WHEN** a client requests a different release or sends an invalid range for a current PMTiles object
- **THEN** the object endpoint returns 404 for the different release or 416 for the invalid range

#### Scenario: Unavailable release is explicit

- **WHEN** release.json has no valid reference or the selected release cannot be read
- **THEN** the manifest endpoint returns 503 and the map reports that data is unavailable

#### Scenario: Missing metadata is rejected

- **WHEN** publication validation sees an unavailable layer without a reason or a layer without a usageNotice
- **THEN** validation fails and the candidate manifest is rejected

### Requirement: Git-controlled releases

GitHub Actions SHALL build, type-check, test and validate the candidate. Protected main SHALL require checks on the exact commit before accepting a push. The scheduled workflow SHALL verify input and output, upload only eligible immutable objects with a scoped secret, verify the uploaded objects and wait for required checks on the release commit before pushing that commit to main in the same workflow run. Only a main update SHALL trigger the production deployment through Cloudflare Git integration. A rollback SHALL use Git revert and the same required checks.

#### Scenario: Unchecked commit is blocked

- **WHEN** a candidate with missing or failed required checks is pushed to main
- **THEN** GitHub rejects the update and production stays on its previous commit

#### Scenario: Validated scheduled candidate is deployed

- **WHEN** the scheduled workflow finds new eligible data, verifies the uploaded objects, and the candidate commit passes the required checks
- **THEN** the same workflow pushes that SHA to main, and Cloudflare Git integration deploys the release.json from that SHA

#### Scenario: Failed or unchanged candidate preserves the release

- **WHEN** validation or upload fails, main advances concurrently, or no eligible data changed
- **THEN** the scheduled workflow records the outcome and leaves main and the current released snapshot unchanged

#### Scenario: Revert restores a previous release

- **WHEN** a checked Git revert restoring a retained release reference reaches main
- **THEN** the deployed Worker serves the previous immutable release

### Requirement: Free publication and data controls

The initial release SHALL use only free services and authorized free data. CI SHALL block publication when remaining free quota cannot be verified or public outputs fail the path, size, field or licensing checks. Raw and restricted files SHALL stay out of Git and public Actions artifacts, and logs SHALL omit or mask sensitive values.

#### Scenario: Free quota or data checks fail

- **WHEN** a candidate requires paid capacity, contains restricted fields or paths, or fails an output size limit
- **THEN** the workflow skips public upload and push, and the map keeps a valid prior release or shows unavailability

#### Scenario: Logs and reports are safe to publish

- **WHEN** a rejected input contains credentials or raw source records
- **THEN** the public run exposes only sanitized diagnostic information and no raw or restricted artifact
