## Purpose

Defines the transit, medical and living-service, and nuisance-facility point layers and how their sources are recorded.

## ADDED Requirements

### Requirement: Dataset survey before building a layer

The system SHALL build a POI layer only from a dataset whose survey record states the page URL, download URL, format, coordinate system, total count, Taipei count, license and source update date, and SHALL list any dataset that fails the survey as "預計加入" with the reason.

#### Scenario: Dataset without coordinates

- **WHEN** the NHI contracted-institution list (data.gov.tw 168341) has no coordinates
- **THEN** the medical layer uses OpenStreetMap `amenity=hospital|clinic` instead and the README source table records the ODbL attribution

#### Scenario: Unverifiable license

- **WHEN** a dataset license cannot be confirmed
- **THEN** no layer is built from it and the drawer shows it under 預計加入

### Requirement: Minimal POI fields and notices

Each POI feature SHALL contain only `name`, `subtype` and coordinates, and each nuisance-facility layer SHALL show the notice "設施位置僅供參考，是否構成困擾因人而異".

#### Scenario: Click a point

- **WHEN** the user clicks a POI at zoom 15
- **THEN** a popup shows name, subtype, source and update date, and no address or phone number

### Requirement: Zoom thresholds and non-color cues

POI layers SHALL show small dots from zoom 13 and icons from zoom 15, and subtypes SHALL differ by shape or text as well as color.

#### Scenario: Subtype legend

- **WHEN** a layer with several subtypes is enabled
- **THEN** its legend lists each subtype with its shape and color

### Requirement: Public output gate keeps passing

Adding `poi/` SHALL NOT require the `--allow-local-only` flag, and any new allow rule SHALL be limited to `poi/` with a test.

#### Scenario: Gate without flag

- **WHEN** `npm run check:public-output` runs without flags after the POI layers are assembled
- **THEN** it passes
