## Purpose

Defines a configurable city list that drives data pipelines, manifest and frontend defaults.

## ADDED Requirements

### Requirement: City configuration drives the pipeline

The system SHALL read a city configuration (id, name, county code, bounding box, center, default zoom, per-dataset sources with status, license and update date) and SHALL build release assets for the selected city without city-specific code changes.

#### Scenario: Rebuild Taipei from configuration

- **WHEN** the Taipei release is rebuilt from the configuration
- **THEN** every output file hash equals the hash of the pre-refactor Taipei release

#### Scenario: Add a city by configuration

- **WHEN** a city configuration for 新北市 is added with its dataset sources
- **THEN** boundaries, district averages and address search build for that city with no change to scripts

### Requirement: Planned datasets are explicit

A dataset whose status is `planned` SHALL appear in the layer drawer as 預計加入 with its reason and SHALL NOT produce an empty layer.

#### Scenario: Missing flood data

- **WHEN** a city has no usable flood dataset
- **THEN** the flood layer shows 預計加入 with the reason and the other layers work normally
