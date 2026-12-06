## Purpose

Visitors can browse verified facility records and authoritative planning layers without mistaking incomplete data for complete coverage.

## ADDED Requirements

### Requirement: Facility coverage disclosure

The map SHALL show published government and OpenStreetMap facility records by category. It SHALL publish source, license, source update date or an explicit unknown date, and coverage exclusions for each layer. A missing facility record SHALL NOT be presented as evidence of absence.

#### Scenario: Partial facility inventory

- **WHEN** a visitor opens a category that includes records for only the listed operators
- **THEN** the map identifies the operators and geographic scope of the published records

#### Scenario: Unavailable facility category

- **WHEN** no licensed records are available for a facility category
- **THEN** the map lists the scope exclusion and does not imply that no facilities of that category exist

### Requirement: Zoning plan overlays

The map SHALL distinguish official primary and detailed land-use plans and show the plan type, zone label and source version for a selected feature.

#### Scenario: Overlapping zoning plans

- **WHEN** a visitor opens overlapping primary and detailed plans
- **THEN** the map identifies both plan types separately and does not replace either plan with an inferred combined zone

### Requirement: Renewal and readjustment availability

The map SHALL display urban-renewal or land-readjustment boundaries only when valid official geometries and distribution rights have been verified. Otherwise it SHALL report unavailable geometry and surface authorized records or the relevant official lookup.

#### Scenario: No verified boundary

- **WHEN** an official renewal record has only descriptive text without verified geometry
- **THEN** the map offers the official record or lookup without drawing an inferred boundary

##### Example: text-only renewal record

- **GIVEN** a renewal CSV row with a project title and no authorized boundary
- **WHEN** the user opens the renewal layer
- **THEN** the record or official directory is available and no map polygon is drawn
