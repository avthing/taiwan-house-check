## Purpose

Visitors can compare Taipei transaction prices at a verified geographic precision and find addresses and landmarks already present in the released search index.

## ADDED Requirements

### Requirement: Licensed transaction ingestion

The pipeline SHALL ingest real batches only after verifying zero-cost access and rights for processing and publication. It SHALL normalize fields, count rejected rows by reason and produce repeatable results for a source version. Raw or restricted records SHALL stay outside Git, public artifacts and logs. The published payload SHALL pass the foundation path, size, field and licensing checks. Published transaction data SHALL use versioned static assets. Oversized citywide point or vector outputs SHALL be split by area, grid or filter bin, or delivered as sharded PMTiles. Each static asset SHALL be smaller than 25 MiB (26,214,400 bytes), within the foundation limit of 20,000 assets for the entire deployment.

#### Scenario: Repeatable batch

- **WHEN** the pipeline processes the same authorized snapshot twice
- **THEN** both runs produce the same accepted set and import totals with no duplicates

#### Scenario: Blocked publication

- **WHEN** a source requires payment, its rights are unconfirmed or the output contains restricted fields or exceeds the shared static asset limits
- **THEN** the proposed release stays unpublished, development can use synthetic fixtures and the public layer reports unavailable when there is no valid previous release

### Requirement: Geocoding precision

The pipeline SHALL verify zero-cost licensing, coverage and accuracy before using a geocoding source. A building marker SHALL represent an exact address point normalized through the house number, including its official subnumber and excluding floor and unit. When geocoding fails validation, the pipeline SHALL publish only reliable district aggregates. With validated geocoding, optional village or street-segment aggregates SHALL require a separately verified source and match. Records without a verified district SHALL appear only in import statistics.

#### Scenario: Only verified house numbers produce markers

- **WHEN** a verified house-number record and a record with only a district match are in the released data
- **THEN** only the verified house-number record can produce a marker and the other record contributes only to the district aggregate

##### Example: floors and subnumbers

| Source fixture | Expected output |
| --- | --- |
| House 12 floor 2 and house 12 floor 4 on the same fully qualified street | A single point for house 12 |
| House 12-1 on that street | A distinct house-number point |
| House range 12–18 | No building marker |

#### Scenario: Geocoding fails validation

- **WHEN** the source lacks confirmed free rights or fails approved address coverage or accuracy criteria
- **THEN** the map offers only district data and identifies the precision downgrade in its foundation manifest metadata

#### Scenario: Optional aggregate requires a verified geographic source

- **WHEN** a transaction has no exact house-number match and no verified village or street-segment mapping
- **THEN** it can contribute only to its verified district aggregate

### Requirement: Zoomed price views

The map SHALL display released district or verified finer-area average unit prices at low zoom and original SVG building symbols with price labels for eligible house-number points at high zoom. The price label SHALL use the most recent eligible transaction with a stable tie-breaker for same-day transactions. It SHALL load static data intersecting the viewport and display the sample count, time period and unit for each aggregate.

#### Scenario: Zoom changes representation

- **WHEN** a visitor crosses the configured building zoom threshold in a release with eligible address points
- **THEN** only eligible points in the viewport appear as building symbols and requests are limited to static files covering the viewport

#### Scenario: Panning does not recompute fixed-area means

- **WHEN** a visitor pans so that only part of a displayed district remains visible
- **THEN** the same district has the same sample count and mean for the selected bins

### Requirement: Transaction filters

The map SHALL offer only the released fixed calendar-year, total-price and building-age bins or the all-values option for each dimension. The pipeline SHALL precompute eligible averages and latest labels for each selectable combination. A concrete bin SHALL exclude records with an unknown value in that dimension. The client SHALL switch between published results and display an explicit no-results state for an empty combination.

#### Scenario: Fixed filters select precomputed results

- **WHEN** a visitor chooses specific year, price and age bins
- **THEN** the map displays the precomputed intersection for those bins, including updated averages and labels where present

##### Example: price boundary and unknown age

- **GIVEN** fixture records A and B in the same district and 2025, each aged 8, at 10 and 12 million TWD with unit prices of 500,000 and 700,000 TWD per square meter, record C at the 20 million TWD upper edge and record D with unknown age
- **WHEN** the fixture selects year 2025, the price bin from 10 million inclusive to 20 million exclusive and the age bin below 10 years
- **THEN** the published aggregate uses A and B and displays 600,000 TWD per square meter and a count of two

### Requirement: Offline address and landmark search

Search SHALL match only addresses and landmarks in the versioned static offline index. Browser and Worker SHALL NOT call a geocoder at request time. A verified zero-cost TGOS integration SHALL be limited to offline batch ingestion with GitHub Actions Secrets.

#### Scenario: Indexed and missing queries

- **WHEN** a visitor searches first for an indexed landmark and then for an unindexed address
- **THEN** the released index supplies the landmark, the address has an explicit no-results state, and neither query calls an external geocoder

#### Scenario: Search index is unavailable

- **WHEN** the release has no authorized address or landmark index
- **THEN** the map keeps its other controls available and identifies search as unavailable
