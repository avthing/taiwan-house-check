## Purpose

A shared Taipei map establishes the basemap, static data delivery and Git-based release workflow used by every layer.

## ADDED Requirements

### Requirement: Taipei basemap browsing

The map SHALL open on Taipei City and support pan and zoom. It SHALL use a self-hosted Taipei z15 PMTiles basemap with OpenStreetMap attribution when a free and authorized cut is available.

#### Scenario: Map opens on Taipei

- **WHEN** a visitor opens the map with a valid basemap and zooms within Taipei
- **THEN** the view updates and keeps attribution visible

#### Scenario: Basemap is unavailable

- **WHEN** the authorized basemap is absent, the free quota gate disables it, or the Worker request limit returns 429
- **THEN** the map keeps its static frame and navigation visible, stops requesting unavailable tiles, and shows an availability message

### Requirement: Layer delivery and metadata

The deployed Git-tracked release.json SHALL be the sole release selector. The selected release SHALL use immutable, versioned Workers Static Assets paths. Ordinary assets SHALL be served directly. The Worker SHALL process Range on the logical PMTiles path. Every layer SHALL use the shared manifest schema with id, dataUrl, status, reason, usageNotice, coverage, importedAt, serviceType and sources. Each listed source SHALL identify its name, URL, license, source update date and version or state which values are unknown. The status enum SHALL be available, degraded, unavailable or unknown. A non-available status SHALL have a reason.

#### Scenario: Published release resolves

- **WHEN** a client loads the manifest and requests an ordinary published asset
- **THEN** the manifest identifies the release and its versioned paths, and the asset is served directly without using a Worker request

#### Scenario: Different release is rejected

- **WHEN** a client requests a logical PMTiles path for a different release
- **THEN** the Worker returns 404

#### Scenario: Unavailable release is explicit

- **WHEN** release.json has no valid reference or the selected release cannot be read
- **THEN** the manifest endpoint returns 503 and the map reports that data is unavailable

#### Scenario: Missing metadata is rejected

- **WHEN** publication validation sees an unavailable layer without a reason or a layer without a usageNotice
- **THEN** validation fails and the manifest is rejected

### Requirement: Logical PMTiles byte ranges

The pipeline SHALL split Taipei z15 PMTiles into two versioned shards, each smaller than the 25 MiB (26,214,400 byte) publication limit. The shard manifest SHALL record the logical total length and each shard's filename, order, offset, length and SHA-256. The Worker SHALL map each valid single range to the original file offsets, using one or both shards as needed. Successful versioned responses SHALL include immutable cache control and CORS headers permitting clients to send Range and read the returned range headers. A Worker invocation SHALL count once against the daily account quota even when it reads two shards.

#### Scenario: Same-shard range returns exact bytes

- **WHEN** a client requests a valid single byte range within one shard
- **THEN** the endpoint returns 206, the matching bytes, Content-Range over the logical file and Accept-Ranges: bytes

#### Scenario: Cross-shard range returns exact bytes

- **WHEN** a valid single range starts in the first shard and ends in the second
- **THEN** the 206 body joins the requested bytes in order and Content-Range reports the logical start, end and total length

##### Example: a range straddling the boundary

- **GIVEN** a test file has 16 bytes and the second shard starts at offset 8
- **WHEN** a client requests bytes=6-9
- **THEN** the response contains the original four bytes at offsets 6 through 9 and Content-Range is bytes 6-9/16

#### Scenario: Invalid range is rejected

- **WHEN** a Range header is invalid, spans multiple ranges, or cannot be satisfied by the logical file
- **THEN** the endpoint returns 416 with Content-Range set to bytes */ followed by the logical length

### Requirement: Git-controlled releases

GitHub Actions SHALL install dependencies with npm ci, type-check, test and validate the public output and static asset limits before building. The workflow SHALL check the assembled static asset package before deployment. Only a successful run for main SHALL deploy with wrangler deploy using CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID from GitHub Secrets. Pull requests SHALL run validation without deploying. Production deployment SHALL occur exclusively in GitHub Actions. Branch protection SHALL be enabled after the automation for Git updates and releases has been verified. Rollback SHALL restore the Git release reference using git revert and run the same validation, build and deploy steps.

#### Scenario: Pull request or failed validation does not deploy

- **WHEN** a pull request runs validation or a run on main fails a required gate
- **THEN** the deployment step is skipped and the active release stays available

#### Scenario: Validated scheduled data is deployed

- **WHEN** a scheduled run produces verified data for a version recorded in release.json on main and the main deployment workflow passes all gates
- **THEN** GitHub Actions builds and deploys the selected version and the public manifest resolves its checked assets

#### Scenario: Failed or unchanged refresh preserves the release

- **WHEN** generation or validation fails, or the refresh produces no eligible change
- **THEN** the scheduled workflow records the outcome and leaves the current release unchanged

#### Scenario: Revert restores a previous release

- **WHEN** a Git revert restoring a prior release reference reaches main and passes validation
- **THEN** GitHub Actions rebuilds and deploys the previous immutable release from the restored reference

### Requirement: Free publication and data controls

The initial release SHALL use Workers Free and authorized free data without a payment method. The free-plan limits are 100,000 Worker requests per account per day and 10 ms CPU per request. Direct static requests SHALL use no Worker request quota. CI SHALL block publication when the free conditions cannot be verified, a static asset is at least 26,214,400 bytes, more than 20,000 assets would be deployed, or public outputs fail the path, size, field or licensing checks. Raw and restricted files SHALL stay out of Git and public Actions artifacts, and logs SHALL omit or mask sensitive values.

#### Scenario: Free quota or data checks fail

- **WHEN** an output requires paid capacity, contains restricted fields or paths, or fails the asset limit
- **THEN** the workflow skips deployment and the map keeps a valid prior release or shows unavailability

#### Scenario: Logs and reports are safe to publish

- **WHEN** a rejected input contains credentials or raw source records
- **THEN** the public run exposes only sanitized diagnostic information and no raw or restricted artifact
