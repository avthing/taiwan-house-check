## Purpose

Defines explicit user-facing disclosures when cities displayed together have mismatched risk dataset availability or scoring coverage.

## ADDED Requirements

### Requirement: Cross-city data parity differences are disclosed

The system SHALL display an explicit notice in the layer legend and score guide whenever member cities in a composite view differ in flood dataset availability, rainfall unit definitions, or border POI coverage.

#### Scenario: Taipei flood available while New Taipei flood unavailable

- **WHEN** the user enables flood or livability score in Greater Taipei composite view
- **THEN** the drawer and legend state that Taipei flood data uses hourly rainfall and is scored whereas New Taipei flood data is unavailable and excluded from deduction
