## Purpose

The released map remains usable across devices and presents traceable, purpose-limited data as scheduled refreshes succeed or fail.

## ADDED Requirements

### Requirement: Attribution and disclaimers

The map and project disclaimer SHALL present aligned usage restrictions. Every layer SHALL present the foundation manifest usageNotice, source, license, source update date or an explicit unknown date, importedAt, and known coverage or availability limits.

#### Scenario: Read provenance and use restrictions

- **WHEN** a visitor opens a published hazard layer and its point summary
- **THEN** the layer identifies its source, license and source update date and the card presents the relevant use restrictions and distinguishes the source date from the import time

### Requirement: Desktop and mobile map controls

Visitors SHALL be able to select layers, pan or zoom, search, inspect a point summary and access legal information on desktop and mobile. Favorites SHALL be stored in browser local storage with no account.

#### Scenario: Use map on mobile

- **WHEN** a visitor on a narrow touch viewport selects a layer and then a point
- **THEN** the map remains navigable and the visitor can read, scroll and dismiss the summary

#### Scenario: Saved location persists locally

- **WHEN** a visitor saves a point and reloads using the same browser profile
- **THEN** the favorite remains available without signing in

### Requirement: Viewport loading limits

The system SHALL enforce configured viewport and zoom loading limits and disclose any resulting aggregation or truncation. Point displays SHALL use a symbol layer and fall back to bounded precomputed data if a verified free-service limit would be exceeded. Superseded requests SHALL NOT replace current view results.

#### Scenario: Dense viewport remains bounded

- **WHEN** a viewport exceeds the configured feature count
- **THEN** the map stays interactive, the response stays within the limit and the map identifies its aggregation or reduced level of detail

##### Example: feature limit in a test fixture

- **GIVEN** a configured limit of 500 features for a layer and 501 matched features
- **WHEN** that layer is requested for the current viewport
- **THEN** the response contains at most 500 features and the map identifies that detail was reduced

### Requirement: Scheduled data releases

GitHub Actions SHALL integrate eligible sources with the foundation release workflow. The workflow SHALL enforce free capacity and the shared public output controls, and update the Git-tracked release.json only for a fully verified release. GitHub Actions SHALL deploy versioned static assets only after validation passes on main. Large datasets SHALL be split into bounded files or PMTiles shards. Each static asset SHALL be smaller than 25 MiB (26,214,400 bytes), within the foundation limit of 20,000 assets for the entire deployment. Failed refreshes SHALL preserve the last valid snapshot. Rollback SHALL use the protected Git revert path.

#### Scenario: Validated refresh

- **WHEN** a scheduled run produces changed eligible data and all release checks pass
- **THEN** GitHub Actions deploys the version selected by release.json on main and the public manifest resolves that version's verified static assets

#### Scenario: Invalid refresh preserves the previous release

- **WHEN** a source or validation step fails after a previously valid release
- **THEN** the current published snapshot remains active and the workflow records the failing step without exposing credentials

##### Example: invalid proposed refresh

- **GIVEN** release v1 is active and proposed release v2 contains an unlicensed layer
- **WHEN** the scheduled release check runs
- **THEN** v1 remains active and v2 does not trigger production deployment

#### Scenario: Restricted output is contained

- **WHEN** a source refresh includes a private field, an output outside the allowed path, or a fixture above an asset size or count limit
- **THEN** the workflow rejects the proposed release, publishes no raw or restricted artifacts and exposes only sanitized logs

#### Scenario: A validated release is reverted

- **WHEN** a checked Git revert restores a prior release.json
- **THEN** the public manifest reports the retained previous release after the new deployment
