## Purpose

Residents can browse Taipei amenities and transport stops, and inspect nearby facilities and school assignments for a selected location.

## ADDED Requirements

### Requirement: Amenity and transport layers

The map SHALL expose separate categories for convenience stores, supermarkets, hospitals, parks, metro exits, YouBike stations and bus stops. Every published category SHALL show its source, license, source update date or an explicit unknown date, and any known coverage restrictions.

#### Scenario: Choose a facility category

- **WHEN** a visitor enables the metro exits category
- **THEN** confirmed exits appear and the published provenance and coverage are visible

#### Scenario: Source unavailable

- **WHEN** a category has no authorized source in the current release
- **THEN** the map marks the category unavailable and displays no misleading coverage claim

### Requirement: Nearby facility counts

The point summary SHALL report distinct mapped facilities by category within 500 meters and 1 kilometer based on straight-line distance to the published facility reference point. Unknown coverage SHALL be identified separately from an observed count of zero.

#### Scenario: Distance boundaries

- **WHEN** a visitor selects a point and all mapped facilities in a category have valid geometry
- **THEN** the summary includes points exactly at each threshold and deduplicates stable facility IDs within each radius

##### Example: duplicated stop at a boundary

| Input | Expected Output |
| --- | --- |
| Stop A at 500 m appears on two routes, Stop B at 1,000 m | 500 m count 1 and 1 km count 2 |
| No mapped stop within 1 km in available source coverage | Display 0 mapped stops |
| The authorized stop dataset is unavailable | Display unavailable |

### Requirement: School assignments

The system SHALL publish elementary and junior high assignments according to the selected source school year. It SHALL distinguish standard and shared assignments and disclose missing or ambiguous boundary information.

#### Scenario: Shared assignment retained

- **WHEN** a visitor selects a neighborhood with both a standard and a shared assignment in the selected year
- **THEN** the card and the corresponding overlays preserve the school names, assignment types and school year

#### Scenario: Unmatched neighborhood

- **WHEN** a boundary has no verified join to a school record
- **THEN** the card reports unavailable assignment for that year and does not infer a neighboring school
