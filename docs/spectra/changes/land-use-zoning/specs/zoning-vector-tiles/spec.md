## Purpose

Defines static vector-tile packaging and interactive map rendering for high-density urban land-use zoning polygons under Cloudflare Workers static asset limits.

## ADDED Requirements

### Requirement: Zoning polygons publish as sharded vector tiles under asset limits

The system SHALL package normalized urban land-use zoning polygons as `zoning.pmtiles` served via the existing sharded PMTiles Range route with every static shard strictly smaller than 25 MiB and within the city's `publicBundleMaxBytes` quota.

#### Scenario: Serve zoning vector tiles via Range request

- **WHEN** the browser requests a byte range of `/data/<releaseId>/zoning.pmtiles`
- **THEN** the Worker returns HTTP 206 with valid PMTiles bytes and `check:assets` passes with zero violations

### Requirement: Zoning layer renders with opacity control and legal disclaimer

The system SHALL place the land-use zoning layer under the District drawer category defaulted to off, provide an opacity slider when enabled, display the statutory `zoneName` on click, and show a disclaimer stating non-urban land is excluded and official zoning certificates govern legal status.

#### Scenario: Inspect a zoning polygon on the map

- **WHEN** the user enables the land-use zoning layer and clicks a commercial or industrial polygon
- **THEN** the map displays the normalized category, original statutory `zoneName`, source attribution, and legal reference notice
