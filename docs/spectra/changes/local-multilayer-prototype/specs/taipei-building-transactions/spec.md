## Purpose

Defines per-building transaction display for Taipei: local-only aggregation, special-transaction handling, icons, zoom tiers, and price and type filters.

## ADDED Requirements

### Requirement: Per-building transaction aggregation kept local-only

The system SHALL aggregate 內政部實價登錄 residential transactions (latest four seasons, with the same seasons of the prior year for comparison) onto 臺北市門牌 coordinates so that one building equals one normalized address, and SHALL write per-building and per-transaction data only under `local-only/price-points/`. The public output gate SHALL reject these files unless `--allow-local-only` is given, and SHALL reject raw remark text, serial numbers and unnormalized addresses in any public output.

#### Scenario: Aggregation coverage

- **WHEN** the price-point build runs on the 114S4 to 115S3 data
- **THEN** 8,463 of 8,469 valid residential rows match a 門牌 (at least 99.9%) and 6,724 buildings are produced, with pre-sale rows excluded

#### Scenario: Public gate blocks local-only data

- **WHEN** `npm run check:assets` runs without `--allow-local-only` on an output containing `local-only/`
- **THEN** it fails with `LOCAL_ONLY_PRESENT`, and `npm run check:local-output` passes for the same output

#### Scenario: Remark text never exported

- **WHEN** a transaction remark mentions 增建 or 陽台外推
- **THEN** only the fixed enumerated tag is exported and the original remark text is absent from every output file

### Requirement: Special transaction handling

The system SHALL treat only relationship, distressed or defective transactions as special, SHALL exclude them from average and latest price, and SHALL still show the latest price of an all-special building in gray with a ※ prefix and a tooltip explaining the deviation risk.

#### Scenario: All-special building

- **WHEN** every transaction of a building is special
- **THEN** its marker shows a gray price prefixed with ※ rather than the words 特殊交易

### Requirement: Building icons and color tiers

Each building marker SHALL use an icon for its 建物型態 (公寓, 華廈, 住宅大樓, 透天厝, 其他) with an age ring in five tiers, and SHALL color price by six unit-price tiers with cut points 55, 65, 75, 90 and 105 萬元 per 坪.

#### Scenario: Price tier color

- **WHEN** a building's latest non-special unit price is 80 萬元 per 坪
- **THEN** its price color is the 75 to 90 tier

### Requirement: Zoom-tiered building display

The system SHALL display buildings as clusters between zoom 13 and 14.5, as WebGL icons from zoom 14.5 without an upper count limit, and SHALL add non-overlapping price labels from zoom 16, giving priority to buildings with more transactions.

#### Scenario: Icons visible when zoomed out

- **WHEN** the map is at zoom 14.5 over central Taipei
- **THEN** about 1,000 individual building icons are visible and no cluster bubbles remain

#### Scenario: Label collision avoidance

- **WHEN** the map is at zoom 16
- **THEN** no two price labels overlap, and buildings whose label is hidden still show their icon

#### Scenario: Open transaction detail

- **WHEN** the user clicks a building icon at zoom 15
- **THEN** a detail panel opens with the address, average price, and every transaction's date, floor, total price, unit price, area and tags

### Requirement: Price and building-type filters

The system SHALL filter by amount range (total price or unit price, bounds inclusive, upper bound optionally unlimited) and by multi-select building type, recompute visible buildings, latest prices and the 12 district averages in the browser, persist the filter in `localStorage`, and show an active filter bar with the matching counts.

#### Scenario: Total price range

- **WHEN** the user selects total price 2,000 to 3,000 萬
- **THEN** the filter bar reports 1,731 buildings and 1,985 transactions, matching an independent calculation from the raw CSV

#### Scenario: Building type only

- **WHEN** the user keeps only 公寓
- **THEN** 2,528 buildings remain

#### Scenario: Empty result

- **WHEN** no transaction matches the filter
- **THEN** the filter bar shows "目前篩選條件下沒有符合的成交，請放寬條件" and district cards show 無符合

#### Scenario: Filter persistence

- **WHEN** the page is reloaded
- **THEN** the previously chosen filter is restored from `localStorage` and invalid stored values fall back to no filter
