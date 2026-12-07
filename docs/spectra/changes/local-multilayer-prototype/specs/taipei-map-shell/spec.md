## Purpose

Defines the full-screen Taipei map shell: category rail, manifest-driven layer drawer, district boundaries with price cards, and offline address search.

## ADDED Requirements

### Requirement: Full-screen map with category rail and layer drawer

The system SHALL render the Taipei map full-screen with a left rail of five category buttons (行政區, 自然現象, 交通, 醫療與生活, 嫌惡設施). Selecting a category SHALL open a drawer listing that category's layers as checkable items, and each layer SHALL be driven by the manifest returned from `/api/layers` including status, reason, purpose, coverage, source, license and source update date.

#### Scenario: Open a category drawer

- **WHEN** the user clicks the 行政區 button on the left rail
- **THEN** a drawer opens listing 行政區界, 臺北市各行政區住宅均價 and 逐棟成交 with checkboxes, and the button shows the count of enabled layers

#### Scenario: Layer without data in this area

- **WHEN** a manifest layer reports that its source has no data for Taipei (for example the 活動斷層地質敏感區 layer)
- **THEN** the layer description SHALL state that no area is designated instead of rendering an unexplained blank overlay

### Requirement: District boundaries and price cards

The system SHALL draw the 12 Taipei district boundaries and SHALL show one price card per district at zoom below 13, each showing the district average price in 萬元 per 坪 over the latest four seasons. A district with fewer than 30 valid samples SHALL NOT show an average. Hovering a card SHALL enlarge it with an animation and highlight the district polygon.

#### Scenario: Initial view has no overlapping cards

- **WHEN** the page loads at the default zoom 12.5
- **THEN** all 12 district cards are visible and no two cards intersect

#### Scenario: Hover a district card

- **WHEN** the pointer moves over a district card
- **THEN** the card scales up with an animation and the matching district boundary is highlighted, and both revert when the pointer leaves

#### Scenario: Cards hand over to building views

- **WHEN** the zoom reaches 13
- **THEN** district cards fade out and building clusters appear

### Requirement: Offline address and road search

The system SHALL provide address and road search that runs entirely against static assets under `search/` (64 address shards and `roads.json`) without calling any third-party geocoder, and SHALL normalize full-width digits and 臺/台 variants before matching.

#### Scenario: Search an address

- **WHEN** the user types 市府路1號 and selects the suggestion
- **THEN** the map flies to that 門牌 coordinate and no request is sent to a host other than the app origin

#### Scenario: Unknown address

- **WHEN** the query matches no 門牌 or road
- **THEN** the search box shows a no-result message and the map does not move
