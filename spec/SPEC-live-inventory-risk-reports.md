# Live Inventory, Risk, and report reads

This supplements the [UI/BFF data-mapping spec](SPEC-ui-bff-data-mapping.md) and its Discovery plan. It applies to the local Cognito BFF and the hosted Inventory and Analysis Lambdas. Every request runs the existing Cognito session, analyst role, workspace, and feature gates before using the configured Platform API workspace reader key.

| BFF route | Platform API workspace resource | Projection |
| --- | --- | --- |
| `GET /api/assets` | `/assets` | Preserve upstream totals and UUIDs. Map the existing Keys view's `type=key` to `key_pair`. Forward name search, supported filters, and paging. Include declared algorithm names, environment, last seen, reported quantum status, and risk score where available. |
| `GET /api/assets/{id}` | `/assets/{id}` | Keep the current detail shape. Project algorithm use, links, and findings through field allowlists. Upstream `404` maps to the existing BFF `404`. |
| `GET /api/risk` | `/risk/assets?limit=50` | Return the first 50 ranked assessed assets using the existing 0–100 scale. Signal additional results with `has_more`. |
| `GET /api/risk?asset={id}` | `/risk/assets/{id}` | Load the selected asset's factors on demand, mapping `label` to the factor name and `points` to its signed contribution. Preserve zero and negative points. |
| `GET /api/risk/applications?limit={n}&offset={n}` | `/risk/applications` | Return the requested ranked application page with business unit, score, severity, assessed/vulnerable counts, HNDL, and readiness. |
| `GET /api/reports/cbom` | `/cbom` | Preserve the existing attachment name and validate the CycloneDX 1.6 envelope. |
| `GET /api/reports/certificates` | `/certificates?state=all&limit=200&offset=…` | Keep existing CSV columns and filename. Project asset UUID, name, UTC expiry, public key algorithm, and signature algorithm. Fail if a complete result cannot be obtained within the deadline, 2,000-row cap, or attachment byte budget. |

## Discovery decisions

| Tab | Platform API workspace resource | Fields |
| --- | --- | --- |
| Code | `/observations?surface=Code` | Repository from `resource`, location, algorithm name, and confidence. Use the observation ID as the row key and keep the resource UUID as the asset ID. The total counts observations. |
| Network | `/endpoints` | Name, application, protocol, cipher suite, key exchange, signature algorithm, and certificate key. The current API endpoint covers TLS. |
| Cloud & KMS | `/keys?type=kms_key` | Name, application, key spec, and reported quantum status. Rotation and HSM remain unavailable. |
| IAM and Infrastructure | `/observations?surface=IAM` and `/observations?surface=Infrastructure` | Use observation IDs for row identity and resource IDs for asset identity. Project allowlisted fields from evidence when present. |

The browser keeps its existing BFF paths. The BFF exposes type and application facets from bounded Platform API reads, forwards ID/name search, supported quantum filtering, and paging, and maps the Overview vulnerable filter to the same weak-plus-vulnerable definition. CryptoBOM’s Applications tab uses the paged application-risk read; the Unmapped and Asset history tabs explain that their required API reads are not available. Risk includes paged application and asset rankings and preserves unavailable values. Live responses use authoritative API fields, and live read failures return the public BFF error envelope. The hosted Inventory Lambda grants Secrets Manager access to the configured key ARN in live mode, matching the other live data Lambdas. The Auth Lambda uses Cognito and DynamoDB for sign-in and sessions.
