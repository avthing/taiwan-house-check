## Purpose

Defines the per-building reference score combining transit, medical, living-service, park, hazard and nuisance-facility factors.

## ADDED Requirements

### Requirement: Reference score with visible breakdown

The system SHALL show, in the building detail panel, a score per factor (交通, 醫療, 生活機能, 公園 as additions; 自然災害, 嫌惡設施 as deductions) and a total between 0 and 100, labelled "參考分數", and SHALL let the user expand each factor to see the nearest facility, its distance and its points.

#### Scenario: Open a building

- **WHEN** the user opens the detail of a building
- **THEN** the panel shows the total, each factor, and the label 參考分數

#### Scenario: Factor without data

- **WHEN** a factor has no data layer for the building's area
- **THEN** that factor is excluded from the total and the panel states that it was not scored

### Requirement: Published formula and calibration

The weights and distance thresholds SHALL be documented in the panel or README and SHALL be calibrated against the distribution of Taipei buildings before release; values are proposals until Barry confirms them.

#### Scenario: Sample recomputation

- **WHEN** 10 sampled buildings are recomputed by an independent script
- **THEN** every score equals the displayed score within rounding

### Requirement: Not an investment judgment

The score SHALL NOT be described as a price prediction or suitability verdict.

#### Scenario: Wording check

- **WHEN** the score is displayed
- **THEN** the surrounding text says it is for reference and lists the data update dates
