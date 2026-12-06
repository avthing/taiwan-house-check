## Purpose

Residents can browse Taipei amenities and transport stops, and inspect nearby facilities and school assignments for a selected location.

## ADDED Requirements

### Requirement: Amenity and transport layers

The map SHALL expose separate categories for convenience stores, supermarkets, hospitals, parks, metro exits, YouBike stations and bus stops. Every category SHALL use the foundation manifest for source, license, source update date, coverage, status and usageNotice. The map SHALL publish only verified free sources as versioned static assets and draw point symbols in a MapLibre symbol layer. Oversized facility or school boundary data SHALL be split into bounded files or PMTiles shards. Each static asset SHALL be smaller than 25 MiB (26,214,400 bytes), within the foundation limit of 20,000 assets for the entire deployment.

#### Scenario: Choose a facility category

- **WHEN** a visitor enables the metro exits category
- **THEN** confirmed exits appear and the published provenance and coverage are visible

#### Scenario: Point symbols render in one layer

- **WHEN** a fixture supplies 500 visible items in a point category
- **THEN** the category renders through its symbol layer without one DOM marker per facility

#### Scenario: Source unavailable

- **WHEN** a category has no authorized source in the current release
- **THEN** the map marks the category unavailable and displays no misleading coverage claim

### Requirement: Nearby facility counts

The browser SHALL report distinct mapped facilities by category within 500 meters and 1 kilometer using the Haversine distance to each loaded WGS84 reference point, a spherical radius of 6,371,008.8 meters, and an inclusive tolerance of 0.10 meter. It SHALL load all relevant released shards for the search radius, independently of the visible viewport and layer visibility. Incomplete fetches SHALL produce unknown, and verified partial coverage SHALL be disclosed beside a partial count.

#### Scenario: A tile outside the viewport supplies a nearby facility

- **WHEN** a selected point is near the viewport edge and a released reference point outside that viewport lies within the search radius
- **THEN** the browser includes that point once after loading the relevant shard

#### Scenario: Distance boundaries

- **WHEN** a visitor selects a point and all mapped facilities in a category have valid geometry
- **THEN** the summary includes points exactly at each threshold and deduplicates stable facility IDs within each radius

##### Example: duplicated stop at a boundary

| Input | Expected Output |
| --- | --- |
| Stop A at 500 m appears on two routes, Stop B at 1,000 m | 500 m count 1 and 1 km count 2 |
| No mapped stop within 1 km in available source coverage | Display 0 mapped stops |
| Stop C at 1,000.05 m and Stop D at 1,000.20 m | Include only C for the 1 km count |
| The authorized stop dataset is unavailable | Display unavailable |
| At least one required shard fails to load | Display unknown |

### Requirement: School assignments

The system SHALL publish elementary and junior high assignments according to the selected source school year. School layers SHALL use the foundation manifest including usageNotice. The map SHALL distinguish standard and shared assignments and disclose missing or ambiguous boundary information.

#### Scenario: Shared assignment retained

- **WHEN** a visitor selects a neighborhood with both a standard and a shared assignment in the selected year
- **THEN** the card and the corresponding overlays preserve the school names, assignment types and school year

#### Scenario: Unmatched neighborhood

- **WHEN** a boundary has no verified join to a school record
- **THEN** the card reports unavailable assignment for that year and does not infer a neighboring school
