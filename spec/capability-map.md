# Capability Map: BFF domain split and UI data contracts

**Status:** Approved by user on 2026-11-29

## Scope

The initiative covers two independently verifiable capabilities: changing the deployed BFF from one catch-all Lambda to a small set of domain Lambdas, and wiring the current UI/BFF domains to the CipherCtrl-Plane API using the supplied OpenAPI contract, schema-shaped mocks, and verified field mappings.

## Modules

| Module id | Responsibility | Depends on |
| --- | --- | --- |
| `bff-domain-lambdas` | Define and implement API Gateway route ownership, domain Lambda boundaries, shared authentication/session policy, per-function permissions, deployment/cutover, and rollback. Keep public `/api/*` paths stable. | — |
| `authentication-flow` | Specify Cognito login, BFF session establishment and validation, protected resource requests, upstream workspace API-key authentication, logout, failure handling, and credential boundaries. | `bff-domain-lambdas` |
| `ui-bff-data-mapping` | Trace visible page data through API calls, BFF projections, upstream fields, and UI rendering; correct supported mappings and specify missing API capabilities. | `bff-domain-lambdas` for final route ownership and handler boundaries |

## Build order

`bff-domain-lambdas` → `authentication-flow` → `ui-bff-data-mapping`

The first module establishes which Lambda owns each route and how shared auth/session behavior is provided. The second uses those stable handler boundaries while reconciling the current pilot contracts with the source UI data map. Existing browser routes remain unchanged through CloudFront and API Gateway.

## Assumptions to review

- The split should be by backend operation/domain, not one Lambda per visual page.
- The `/api/*` browser contract and CloudFront/API Gateway entry point should remain stable during the migration.
- Authentication, Cognito allowlist checks, and DynamoDB-backed sessions should use one shared implementation across domain Lambdas.
- The split should use the smallest number of functions that provides useful permission, scaling, release, or failure isolation; the candidate domains in the existing plan are not a requirement to create a function for each row.
- The supplied OpenAPI 3.1.0 schema and schema-shaped response mocks define the planned upstream contract; they do not prove live API availability or behavior. The data mapping work must distinguish those from current synthetic pilot fixtures and redacted live responses.
- Initial BFF upstream access uses a manually provisioned, least-privilege workspace API key. Automatic key provisioning and per-user Cognito-to-API identity linking are deferred. The API's existing `cc_session` cookie login and its expiry response are not part of the BFF data-auth flow.

## Review gate

Approved module order and specs: [BFF domain Lambdas](SPEC-bff-domain-lambdas.md), [authentication flow](SPEC-authentication-flow.md), then [UI/BFF/API data mapping](SPEC-ui-bff-data-mapping.md).
