## Purpose

The released map remains usable across devices and presents traceable, purpose-limited data as scheduled refreshes succeed or fail.

## ADDED Requirements

### Requirement: Attribution and disclaimers

The map and project disclaimer SHALL present aligned usage restrictions. Every layer SHALL expose source, license, source update date or an explicit unknown date, and known coverage or availability limits.

#### Scenario: Read provenance and use restrictions

- **WHEN** a visitor opens a published hazard layer and its point summary
- **THEN** the layer identifies its source, license and source update date and the card presents the relevant use restrictions

### Requirement: Desktop and mobile map controls

Visitors SHALL be able to select layers, pan or zoom, search, inspect a point summary and access legal information on desktop and mobile. Favorites SHALL be stored in browser local storage with no account.

#### Scenario: Use map on mobile

- **WHEN** a visitor on a narrow touch viewport selects a layer and then a point
- **THEN** the map remains navigable and the visitor can read, scroll and dismiss the summary

#### Scenario: Saved location persists locally

- **WHEN** a visitor saves a point and reloads using the same browser profile
- **THEN** the favorite remains available without signing in

### Requirement: Viewport loading limits

The system SHALL enforce configured viewport and zoom loading limits and disclose any resulting aggregation or truncation. Superseded requests SHALL NOT replace current view results.

#### Scenario: Dense viewport remains bounded

- **WHEN** a viewport exceeds the configured feature count
- **THEN** the map stays interactive, the response stays within the limit and the map identifies its aggregation or reduced level of detail

##### Example: feature limit in a test fixture

- **GIVEN** a configured limit of 500 features for a layer and 501 matched features
- **WHEN** that layer is requested for the current viewport
- **THEN** the response contains at most 500 features and the map identifies that detail was reduced

### Requirement: Scheduled data releases

GitHub Actions SHALL run scheduled source refreshes and verify outputs and metadata before release. A GitHub push SHALL trigger Cloudflare Git integration. Failed refreshes SHALL preserve the last valid published snapshot.

#### Scenario: Validated refresh

- **WHEN** a scheduled run produces changed eligible data and all release checks pass
- **THEN** the run publishes traceable artifacts and pushes a release reference that Cloudflare Git integration deploys

#### Scenario: Invalid refresh

- **WHEN** a source or validation step fails after a previously valid release
- **THEN** the current published snapshot remains active and the workflow records the failing step without exposing credentials

##### Example: invalid candidate

- **GIVEN** release R1 is active and candidate R2 contains an unlicensed layer
- **WHEN** the scheduled release check runs
- **THEN** R1 remains the active release and R2 does not trigger production activation
