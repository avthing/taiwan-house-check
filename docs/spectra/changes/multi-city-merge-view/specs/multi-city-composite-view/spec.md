## Purpose

Defines composite multi-city viewing so users can display adjacent cities simultaneously on one map canvas without breaking viewport lazy loading or city namespacing.

## ADDED Requirements

### Requirement: Composite city view loads multiple manifests and overlays

The system SHALL allow selecting a composite view containing multiple configured cities and SHALL load each member city's manifest, district boundaries, district prices, and enabled POI layers into one map canvas with `cityId` namespacing.

#### Scenario: Display Taipei and New Taipei together

- **WHEN** the user selects the Greater Taipei composite view in the city selector
- **THEN** the map renders both Taipei (12 districts) and New Taipei (29 districts) on the shared covering basemap without district key collisions

#### Scenario: Partial city failure degrades gracefully

- **WHEN** one member city's manifest returns HTTP 503 while another member city succeeds
- **THEN** the map renders the available city's layers and shows a non-blocking notice naming the unavailable city

### Requirement: Composite building price points remain viewport-lazy

The system SHALL key building price-point district shards by `cityId:district` and SHALL fetch only districts intersecting the active viewport at zoom 13 or higher.

#### Scenario: Zoom into cross-border neighborhood

- **WHEN** the user zooms to zoom 15 at the Zhongzheng and Yonghe border in composite mode
- **THEN** only the intersecting Taipei and New Taipei district shards are fetched and rendered together
