## Purpose

The site owner can see long-term anonymous usage statistics from daily aggregates, through a page that only the owner can open.

## ADDED Requirements

### Requirement: Daily aggregation into durable storage

The system SHALL run a scheduled job once per day that aggregates the previous Taipei calendar day of raw events into a D1 database, storing counts only (events per name, per city, per hour and weekday, per filter band and per feature) and SHALL NOT store anonymous visitor IDs in D1.

#### Scenario: Aggregate matches raw counts

- **WHEN** the job runs for a day that has known raw events
- **THEN** the stored counts equal the counts obtained by querying the raw dataset for the same day and host kind `prod`

#### Scenario: Re-running a day is idempotent

- **WHEN** the job runs twice for the same day
- **THEN** the stored rows for that day are replaced, not duplicated

#### Scenario: No identifiers in D1

- **WHEN** the D1 tables are inspected
- **THEN** no column holds an anonymous visitor ID

### Requirement: Distinct visitors per day without cross-day linking

The system SHALL record the number of distinct anonymous visitors per day as a single count and SHALL NOT keep the identifiers that produced it.

#### Scenario: Daily distinct count

- **WHEN** one visitor sends many events in a day
- **THEN** the daily distinct visitor count increases by one

### Requirement: Protected admin statistics page

The system SHALL serve an admin statistics page and its data endpoint only to requests authenticated by Cloudflare Access, SHALL verify the Access token in the Worker, and SHALL deny all other requests.

#### Scenario: Unauthenticated request

- **WHEN** a request without a valid Access token asks for the admin page or its data
- **THEN** the response is 401 or 403 and no statistics are returned

#### Scenario: Authenticated request

- **WHEN** an authenticated owner opens the admin page
- **THEN** it shows visits by Taipei hour and weekday, city and district distribution, popular filter bands and a feature funnel for a selectable date range

### Requirement: Privacy page reflects long-term storage

The system SHALL update `/privacy` to state that anonymous daily counts are kept long term while raw events expire, and SHALL do so in the same release that starts the daily aggregation.

#### Scenario: Statement ships with the feature

- **WHEN** the daily aggregation is enabled in production
- **THEN** the deployed privacy page mentions the long-term daily counts
