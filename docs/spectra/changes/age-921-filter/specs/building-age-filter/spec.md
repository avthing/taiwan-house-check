## Purpose

Visitors can filter homes by building age and by completion time relative to the 921 earthquake, consistently across the explore panel, the condition finder and the novice quick finder, with honest labels for estimates and unknown values.

## ADDED Requirements

### Requirement: Shared age and completion-time rules

The system SHALL decide age-based and completion-time conditions with one shared set of functions used by the explore panel, the condition finder and the novice quick finder, so that the same building data yields the same result on every surface.

#### Scenario: Same data, same result on every surface

- **WHEN** the same set of buildings is filtered by "within 10 years" from the explore panel, the condition finder and the novice quick finder
- **THEN** each surface keeps exactly the same buildings

#### Scenario: Post-921 completion boundary

- **WHEN** a building's completion year-month is evaluated for "completed after 921"
- **THEN** it passes only when the value is ROC 88/10 or later

##### Example: completion boundary values

| Completion year-month (ROC YYYMM) | Post-921 completed | New seismic generation (estimated) |
| --------------------------------- | ------------------ | ---------------------------------- |
| 08809                             | no                 | no                                 |
| 08810                             | yes                | no                                 |
| 09112                             | yes                | no                                 |
| 09201                             | yes                | yes                                |
| empty or malformed                | no                 | no                                 |

### Requirement: Age quick tags and custom range

The system SHALL offer the quick tags "within 5 years", "within 10 years", "within 20 years" and "30 years or more", which are mutually exclusive and clearable, and in expert mode SHALL allow a custom minimum and maximum age in whole years.

#### Scenario: Quick tag selection is exclusive

- **WHEN** the user selects "within 10 years" while "within 5 years" is selected
- **THEN** only "within 10 years" is active and the age range becomes 0 to 10

#### Scenario: Custom range replaces the quick tag highlight

- **WHEN** an expert types a custom minimum of 2 and maximum of 10 that does not match any quick tag
- **THEN** no quick tag is highlighted and the filter applies the range 2 to 10

### Requirement: Estimated new-seismic-generation label is disclosed

The system SHALL label the ROC 92/01 threshold as "新耐震規範世代（推估）" and SHALL show plain-language help that it is estimated from the completion year, is not a legal determination and does not mean a building is safer.

#### Scenario: Help text is available

- **WHEN** the user opens the completion-time help in the novice quick finder or the explore panel
- **THEN** the help states that buildings completed from 2003 probably followed the post-921 revised rules and that this is an estimate, not a legal determination

### Requirement: Unknown ages are excluded and counted

When any age or completion-time condition is active, the system SHALL exclude buildings whose completion year-month is missing or unusable and SHALL show how many matching-otherwise buildings were left out together with a note that pre-sale units are not in the data.

#### Scenario: Unknown-age notice

- **WHEN** an age condition is active and one building that meets every other condition has no completion year-month
- **THEN** the filter bar shows that one building has unknown age and was not included, and notes that pre-sale units are not in the data

### Requirement: Backward-compatible persistence and sharing

The system SHALL keep existing `sf921=1` links and stored explore and condition-finder states working, and SHALL encode the new age conditions in shared map URLs only for the explore surface.

#### Scenario: Legacy 921 link

- **WHEN** a user opens a link that contains only `sf921=1`
- **THEN** the "completed after 921" condition is active and no other age condition is set

#### Scenario: Legacy finder state

- **WHEN** a stored condition-finder state from before this change is loaded
- **THEN** it loads without error and the age conditions default to inactive

#### Scenario: Round trip of new parameters

- **WHEN** an explore state with maximum age 20 and the new-seismic-generation label is encoded into a URL and decoded again
- **THEN** the decoded state equals the original

### Requirement: Active filter bar reflects age conditions

The system SHALL show each active age or completion-time condition as its own removable tag in the active filter bar.

#### Scenario: Remove a single tag

- **WHEN** the user removes the "within 10 years" tag while "completed after 921" is also active
- **THEN** only the age range is cleared and the 921 condition stays active

### Requirement: Novice advanced section uses one scroll area

In novice mode, when the advanced section is expanded, the system SHALL present the left column as a single scroll area with the quick finder at the top, followed by a collapsible "進階篩選" heading and the tab row, keeping the tab row and the explore footer visible while scrolling. Expert mode and the collapsed novice state SHALL be unchanged.

#### Scenario: Single scrollable element

- **WHEN** novice mode is expanded on any of the three tabs
- **THEN** exactly one element in the left column is scrollable

#### Scenario: Expert mode unchanged

- **WHEN** expert mode is rendered before and after this change at the same viewport
- **THEN** the rendered screenshots are identical
