## Purpose

Defines normalization of city-specific Taiwan urban planning land-use zoning shapefiles into a consistent six-group taxonomy while preserving original statutory zone labels.

## ADDED Requirements

### Requirement: Urban zoning shapefiles normalize to six standard groups

The system SHALL transform city urban-planning shapefiles from TWD97 to WGS84, map each polygon to one of six standard `zoneGroup` values (`residential`, `commercial`, `industrial`, `conservation`, `public`, `other`), and retain the original statutory `zoneName` without cadastral parcel IDs or owner data.

#### Scenario: Normalize Taipei and New Taipei zoning labels

- **WHEN** zoning shapefiles containing "第三種住宅區" and "乙種工業區" are processed
- **THEN** the pipeline maps them to `residential` and `industrial` respectively while preserving the original `zoneName` and passing `public-output-gate`
