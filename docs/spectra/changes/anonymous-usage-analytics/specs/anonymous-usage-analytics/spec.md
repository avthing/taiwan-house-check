## Purpose

The site learns how it is used through anonymous, consent-based, banded events and basic traffic counts, while telling visitors plainly what is and is not recorded.

## ADDED Requirements

### Requirement: Consent gate for behavioural events

The system SHALL record behavioural events and keep an anonymous visitor ID only after the user has granted consent, SHALL show a first-visit consent banner with equally prominent "agree" and "decline" actions, and SHALL treat a browser Global Privacy Control or Do Not Track signal as declined when the user has not chosen manually.

#### Scenario: Declined means nothing is sent or stored

- **WHEN** the user declines, then switches mode, changes city and opens the privacy page
- **THEN** no request is sent to `/api/e` and no anonymous ID exists in local storage

#### Scenario: Withdrawing consent deletes the ID

- **WHEN** a user who previously agreed turns the setting off
- **THEN** the stored anonymous ID is deleted and no further events are sent

#### Scenario: Privacy signal without a manual choice

- **WHEN** the browser sends Global Privacy Control or Do Not Track and the user has never chosen
- **THEN** consent is treated as declined and the banner is not shown, while the privacy page lets the user opt in manually

### Requirement: Anonymous visitor ID with rotation

The system SHALL store a random identifier unrelated to any personal data, SHALL create it only after consent, and SHALL replace it after 90 days.

#### Scenario: Rotation boundary

- **WHEN** an ID is 89 days old and then 91 days old
- **THEN** it is kept at 89 days and replaced at 91 days

### Requirement: Whitelisted, banded event payloads

The system SHALL only send events from a fixed whitelist, with prices, distances and scores reported as bands rather than exact numbers, and SHALL never send IP addresses, address search text, coordinates, User-Agent strings, feedback content or any free text.

#### Scenario: Filter event uses bands

- **WHEN** the user applies a maximum total price of 1,823 (ten-thousand NTD)
- **THEN** the event carries the band `1500-2000` and not the exact value

#### Scenario: Filter event is debounced and default-free

- **WHEN** the user moves a slider repeatedly and then pauses for two seconds
- **THEN** one `filter_apply` event is sent, and clearing everything back to defaults sends none

### Requirement: Server-side validation and storage

The system SHALL accept events only through `POST /api/e` with same-origin requests, JSON bodies of at most 2 KiB and whitelisted names and fields, and SHALL write accepted events to the Analytics Engine dataset with the host kind (`prod`, `preview`, `local`), Taipei-time hour and weekday and the visitor country only.

#### Scenario: Rejections write nothing

- **WHEN** a request has an unknown event name, an oversized body, a wrong field type or a cross-site origin
- **THEN** the response is 400 or 403 and nothing is written

#### Scenario: Valid event

- **WHEN** a valid `page_view` event is posted from the same origin
- **THEN** the response is 204 and one data point is written with the host kind of the request

#### Scenario: Missing binding is harmless

- **WHEN** the Analytics Engine binding is absent (local or test)
- **THEN** the response is still 204 and nothing throws

### Requirement: Basic traffic stays without consent

The system SHALL load the Cloudflare Web Analytics beacon, which uses no cookies, on every page regardless of the consent choice, only when the build supplies a site token, and SHALL include nothing from it when no token is configured.

#### Scenario: Token controls the beacon

- **WHEN** the site is built with and without `VITE_CF_WA_TOKEN`
- **THEN** the built pages contain the beacon script only in the build with a token

### Requirement: Plain-language privacy page

The system SHALL provide a standalone `/privacy` page, linked from the banner, the settings panel and page footers, that states in plain language what is and is not recorded, why, how long raw events are kept, how to change the choice and which browser storage keys the site uses, and SHALL describe only what the system actually does.

#### Scenario: Choice can be changed on the page

- **WHEN** the user toggles the consent switch on `/privacy`
- **THEN** the stored consent choice changes immediately and matches the banner and settings state

#### Scenario: Retention statement matches reality

- **WHEN** the privacy page states a retention period for raw events
- **THEN** the period equals the Analytics Engine retention documented by Cloudflare at the time of writing
