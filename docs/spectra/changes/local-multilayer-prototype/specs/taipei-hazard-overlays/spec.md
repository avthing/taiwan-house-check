## Purpose

Defines how geological and flood hazard layers are delivered: through a whitelisted same-origin WMS proxy and static flood GeoJSON, with explicit usage limits.

## ADDED Requirements

### Requirement: Same-origin whitelisted WMS proxy for geological layers

The system SHALL serve GSMMA geological WMS layers only through `/api/wms/gsmma`, which SHALL use a fixed upstream host, accept only the layers `WMS/25K_Geomap_fault_2021`, `WMS/Sensitive_area_fault` and `WMS/Geomap_Envi_Soil_liquefatcion_2021`, translate the request to EPSG:4326 with latitude-first axis order, and cache tiles in `caches.default` for 24 hours. The browser SHALL NOT call the upstream host directly.

#### Scenario: Whitelisted layer tile

- **WHEN** the map requests a 512 px tile for `WMS/25K_Geomap_fault_2021`
- **THEN** the proxy returns an image with a long-lived cache header, and a repeated request is served from cache

##### Example: Measured latency

- **GIVEN** a cold cache for the fault layer
- **WHEN** the first Taipei view is loaded, then reloaded
- **THEN** first load completes in about 1.28 seconds (previously 3.1 seconds) and a cached tile returns in about 16 milliseconds

#### Scenario: Non-whitelisted layer

- **WHEN** a request names any layer outside the whitelist or any other upstream host
- **THEN** the proxy responds with HTTP 400 and does not contact the upstream

#### Scenario: Upstream failure

- **WHEN** the upstream does not respond
- **THEN** the proxy responds with HTTP 502 and the layer panel shows an unavailable state with the reason

### Requirement: Flood potential static layer

The system SHALL provide the 臺北市淹水潛勢 layer as static GeoJSON converted from the official KML (dataset 121550) with three rainfall scenarios (78.8, 100 and 130 mm per hour), and SHALL state in the layer description that the data is a simulation for reference and not an assessment of any single property.

#### Scenario: Switch flood scenario

- **WHEN** the user selects the 130 mm per hour scenario
- **THEN** only that scenario's polygons are drawn and the legend reflects its depth classes

### Requirement: Hazard layers carry usage limits

Every hazard layer SHALL display purpose, coverage, source and update date from the manifest, and SHALL NOT claim to replace on-site or official parcel-level inquiry.

#### Scenario: Open layer explanation

- **WHEN** the user clicks 說明 on a hazard layer
- **THEN** the panel shows source, update date, coverage and the limitation sentence
