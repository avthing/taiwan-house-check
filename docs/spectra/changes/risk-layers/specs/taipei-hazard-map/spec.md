## Purpose

Visitors can inspect separate official hazard layers and read the evidence available at a Taipei location.

## ADDED Requirements

### Requirement: Hazard overlays

The map SHALL expose separate toggles for active faults, soil liquefaction and flood potential, using the foundation manifest for source, license, source update date, usageNotice and coverage status for each layer. The flood layer SHALL identify the selected rainfall scenario and retain its original units.

#### Scenario: Independent layers

- **WHEN** a visitor toggles liquefaction while viewing the flood layer
- **THEN** only the liquefaction visibility changes and the flood scenario remains selected

### Requirement: Location hazard summary

The system SHALL display source facts and separate red, yellow or green classifications under approved mapping rules, or a neutral unknown state when evidence is unavailable. It SHALL NOT calculate or display a composite score. Liquefaction SHALL carry a restriction against site-specific design and flooding SHALL carry a disaster prevention and response use restriction.

The browser SHALL classify the selected point using unsimplified vector query tiles at a fixed source maxzoom, independent of the visible zoom. The browser SHALL fetch query tiles from versioned static assets and perform the geometry query locally. Each static asset SHALL be smaller than 25 MiB (26,214,400 bytes), within the foundation limit of 20,000 assets for the entire deployment.

#### Scenario: Covered point

- **WHEN** a visitor selects a Taipei point with a known source result
- **THEN** the card shows each hazard result and color separately, both usage restrictions, and no composite score

#### Scenario: Query uses fixed geometry

- **WHEN** a visitor selects the same point near a tile seam at two different map zooms
- **THEN** the browser queries the same fixed-zoom geometry and returns the same classification, or unknown when the boundary cannot be resolved

#### Scenario: Missing result

- **WHEN** a source times out, has no verified coverage, or has only a visual overlay or official lookup
- **THEN** the corresponding row displays an unknown state and does not render a green classification

##### Example: low and unknown in the same card

| Input | Expected Output |
| --- | --- |
| Liquefaction class Low in a covered polygon, approved Low-to-green mapping | Green liquefaction row labeled Low |
| Fault WMS image without verified point-query coverage | Neutral fault row labeled Unknown |
| Flood depth intentionally omitted by a source display cutoff | No displayed depth for the selected scenario, with the omission explained |

### Requirement: Official hazard comparison

The hazard pipeline SHALL use only free and authorized sources and preserve provenance for comparable official point checks. A layer and scenario SHALL qualify for graded publication only after meeting the approved sample and agreement criteria.

#### Scenario: Ground truth regression

- **WHEN** a proposed release is compared against recorded official results for 20 to 30 Taipei locations at matching versions and scenarios
- **THEN** the comparison reports agreement per layer and lists mismatches by point, layer and source, retaining the previous validated release or using a verified fallback for a failing layer

##### Example: proposed release below the approved agreement cutoff

- **GIVEN** a regression fixture with 24 comparable fault results and an approved minimum above 22 of 24
- **WHEN** 22 results match the recorded official query
- **THEN** that release does not qualify for graded publication
