## Purpose

Defines ingestion of verified Taiwanese open government registries and OpenStreetMap features to expand NIMBY facility coverage while keeping strict field minimization and legal exclusions.

## ADDED Requirements

### Requirement: Official NIMBY registries enrich point layers with licenses

The system SHALL ingest verified open-data registries (incinerators, landfills, wastewater treatment plants, columbariums, airports, correctional facilities, and optional registered temples) with source name, source URL, license ID, license URL, and update date recorded in manifest.json.

#### Scenario: Build enriched NIMBY layers for a city

- **WHEN** the city POI build pipeline runs with verified official NIMBY datasets
- **THEN** output GeoJSON files contain only whitelisted public fields (`id`, `name`, `subcategory`, `iconKey`, `source`, `updatedAt`) and pass `public-output-gate`

### Requirement: Restricted or legally sensitive categories are explicitly excluded

The system SHALL NOT include cellular base station coordinates or adult-entertainment business labels and SHALL disclose these exclusions in layer metadata and documentation.

#### Scenario: Verify excluded NIMBY categories

- **WHEN** the user opens the NIMBY layer information panel
- **THEN** the excluded categories list states that base stations and adult-entertainment venues are not included due to regulatory and data-reliability boundaries
