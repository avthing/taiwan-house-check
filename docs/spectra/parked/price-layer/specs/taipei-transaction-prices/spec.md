## Purpose

Visitors can compare mapped transaction prices at a geographic precision supported by the published transaction data.

## ADDED Requirements

### Requirement: Licensed transaction ingestion

The pipeline SHALL ingest Taipei transaction batches only after the source rights for the intended processing and publication have been recorded. It SHALL normalize fields, identify rejected rows by reason and produce repeatable results for the same source version.

#### Scenario: Repeatable batch

- **WHEN** the pipeline processes the same authorized source snapshot twice
- **THEN** the second run produces the same accepted transaction records and import totals with no duplicates

#### Scenario: Blocked publication

- **WHEN** rights to process or distribute an input are unconfirmed
- **THEN** the pipeline uses authorized synthetic fixtures for development and keeps that input out of publication

### Requirement: Geocoding precision

The pipeline SHALL verify coverage and licensing before using a geocoding source and SHALL cache permitted offline batch results. Inexact coordinates SHALL be represented at a verified street segment or village. Records without a reliable geographic match SHALL stay outside map results and appear in import statistics. Live geocoding SHALL occur only after an explicit search-box submission.

#### Scenario: Precision controls display

- **WHEN** a verified exact match and an approximate street match are present in the same viewport
- **THEN** the exact match is eligible for a building marker and the street match contributes to an aggregate with a precision label

##### Example: approximate address

- **GIVEN** a transaction whose address matches street segment S1 but has no verified building match
- **WHEN** the map zooms in over segment S1
- **THEN** the transaction appears only in the street or village aggregate and no building marker represents it

#### Scenario: Search isolated from ingestion

- **WHEN** a visitor submits an address and then pans the map
- **THEN** only the explicit address submission can trigger a live lookup and the pan uses published cached transaction data

### Requirement: Zoomed price views

The map SHALL show district or village average unit prices at low zoom and original SVG building markers with price labels for eligible records at high zoom. Queries SHALL be limited to the current viewport and return only display data for that zoom mode.

#### Scenario: Zoom changes representation

- **WHEN** a visitor crosses the configured building zoom threshold with building matches in the viewport
- **THEN** the map shows building markers only for those matches and never requests buildings outside the current viewport

##### Example: zoom boundary

- **GIVEN** test fixture building threshold 16 and one eligible building inside the viewport
- **WHEN** zoom is 15.9 and then 16
- **THEN** the first request returns aggregates and the second includes the eligible building marker

### Requirement: Transaction filters

The map SHALL apply inclusive building age, total price and transaction year filters before computing display aggregates or building labels. A record with an unknown filtered field SHALL be excluded when that filter is active.

#### Scenario: Filters affect aggregation

- **WHEN** the visitor changes the year or price range
- **THEN** the visible average and marker set are recomputed from all and only matching viewport transactions

##### Example: year and price boundaries

- **GIVEN** eligible records A and B in the same village from 2025 priced at 10 and 12 million TWD with unit prices of 500,000 and 700,000 TWD per square meter, and record C from 2024
- **WHEN** the year filter is 2025 and total-price bounds are 10 and 12 million TWD
- **THEN** the result includes A and B and reports an average of 600,000 TWD per square meter
