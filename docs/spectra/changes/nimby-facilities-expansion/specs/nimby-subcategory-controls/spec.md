## Purpose

Defines fine-grained NIMBY subcategory toggles and scoring opt-in boundaries so users can inspect specific facility types without visual clutter or unintended score distortion.

## ADDED Requirements

### Requirement: NIMBY subcategories are independently toggleable

The system SHALL organize expanded NIMBY facilities into distinct thematic layers with shape-and-text legend symbols so users can toggle power infrastructure, waste/wastewater, funeral/columbarium, temple, and airport/correctional layers independently.

#### Scenario: Toggle temple layer independently

- **WHEN** the user opens the NIMBY drawer category
- **THEN** registered temples default to unchecked and can be enabled independently without enabling other NIMBY layers
