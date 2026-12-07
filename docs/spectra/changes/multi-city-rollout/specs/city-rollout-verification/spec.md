## Purpose

Defines the per-city data availability checks and acceptance gates before a city is considered complete.

## ADDED Requirements

### Requirement: Per-city data survey

Before building a city, the system SHALL record for each dataset its URL, format, coordinate system, count, coverage of the city, license and update date, and SHALL compute the address match rate between 實價登錄 rows and 門牌 coordinates.

#### Scenario: Match rate below threshold

- **WHEN** the address match rate for a city is below 95%
- **THEN** the city is marked as degraded precision, the map states the precision, and the unmatched rows are listed in the verification report

### Requirement: Rollout order and acceptance

Cities SHALL be added one at a time in the configured order, and a city SHALL be marked complete only after typecheck, tests, build and the output gate pass and Barry has reviewed it locally.

#### Scenario: Second city starts after Taipei acceptance

- **WHEN** Taipei has not been accepted by Barry
- **THEN** no second-city implementation task is started
