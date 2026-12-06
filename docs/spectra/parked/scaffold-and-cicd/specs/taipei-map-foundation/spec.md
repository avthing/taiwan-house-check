## Purpose

A shared Taipei map establishes the basemap, data delivery and Git-based release workflow used by every layer.

## ADDED Requirements

### Requirement: Taipei basemap browsing

The map SHALL open on Taipei City and support pan and zoom, with a self-hosted Taipei Protomaps PMTiles basemap and visible OpenStreetMap attribution.

#### Scenario: Map opens on Taipei

- **WHEN** a visitor opens the map and zooms within Taipei
- **THEN** the view updates using the R2-backed basemap and keeps attribution visible

### Requirement: Layer delivery and metadata

The Worker SHALL publish the active layer manifest and serve released data from R2. D1 SHALL hold the active release reference. Each published layer SHALL identify its source, license and source update date or an explicit unknown date.

#### Scenario: Published release resolves

- **WHEN** the client loads the manifest for an active release
- **THEN** the Worker returns its layer metadata and data paths and honors byte-range requests for PMTiles

#### Scenario: Unavailable release is explicit

- **WHEN** no active release can be read
- **THEN** the API returns an unavailable response and the map reports that data is unavailable

### Requirement: Git-controlled releases

GitHub Actions SHALL build, type-check and test changes and expose a scheduled data workflow entry point. Cloudflare releases SHALL be triggered by a GitHub push through Cloudflare Git integration.

#### Scenario: Build and release trace

- **WHEN** a change passes checks and is pushed to main
- **THEN** the corresponding Actions and Cloudflare Git integration runs are traceable to that commit and a published health endpoint responds
