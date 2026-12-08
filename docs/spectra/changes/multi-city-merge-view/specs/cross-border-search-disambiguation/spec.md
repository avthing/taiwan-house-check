## Purpose

Defines offline address search merging across multiple cities so duplicate road names in different cities remain unambiguous.

## ADDED Requirements

### Requirement: Multi-city search labels include city and district

The system SHALL merge road indices from all active cities in composite mode and SHALL display both city name and district name on every search suggestion so identical road names are disambiguated.

#### Scenario: Search duplicate road name across Taipei and New Taipei

- **WHEN** the user types "中山路" while viewing Greater Taipei
- **THEN** the suggestion list displays candidates from both 臺北市 and 新北市 with explicit city and district prefixes and flies to the selected city's coordinates
