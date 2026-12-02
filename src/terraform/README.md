# AWS Terraform export

Choose a service in the designer and open its **Terraform** tab to configure an export variant. The editor generates fields from the pinned AWS provider schema. Enable **Show optional fields** for settings that Terraform requires only in certain combinations. Lists and sets use repeatable rows, maps use key and value editors, and nested blocks expand into groups. Advanced JSON remains available for structured fields. Configure existing infrastructure by supplying its IDs or ARNs as field values.

Connect two nodes to open the destination's Terraform panel. Choose a relationship on either endpoint. Named relationships explain what they generate. Use **Manual bindings** to bind a source output to a destination input, or **Diagram only** to show the interaction on the canvas. An explicit dependency makes the destination wait for the source. The three static-site templates include their provisioning bindings and expose their preset settings in the same Terraform panel. The standalone S3 website is public read-only. The CloudFront presets keep the bucket private and use origin access control. The DNS preset creates an ACM certificate in `us-east-1`. It needs a domain you control and DNS delegation to the generated Route 53 zone before ACM can complete validation.

The exporter accepts a versioned graph and generates `main.tf`. Address labels come from saved node IDs. The adapter for the old API payload preserves compatible legacy resource labels. When re-exporting a legacy deployment, review the Terraform plan for added or removed resources, particularly for S3 access and DNS. Use placeholders for sensitive input in drafts and supply secrets outside the design in the deployment project.

## Relationship coverage

The registry matches each pair of supported resource and module variants. Schema-backed rules cover scalar and collection references for networking, identity, encryption, storage, databases, containers, events, observability, and other AWS families. Named integrations can also generate resources and policies.

| Integration | Generated Terraform |
| --- | --- |
| Lambda to DynamoDB | A configurable environment variable and table-scoped inline role policy for read, write, or both |
| SQS, DynamoDB Streams, or Kinesis to Lambda | An event source mapping and source-scoped execution role policy |
| S3 bucket or SNS topic to Lambda | An object-created notification or subscription and invocation permission scoped to the source |
| EventBridge rule to Lambda | A rule target and rule-scoped Lambda invocation permission |
| SNS topic or EventBridge rule to SQS | A subscription or rule target and a source-scoped statement in one queue policy |
| API Gateway HTTP API to Lambda | A proxy integration, an IAM-authenticated route, Lambda invocation permission scoped to the API, and an auto-deployed default stage |

Lambda must have an execution role in the deployment account. Its trust policy, application code, logging, access to DynamoDB indexes, and any KMS permissions remain separate configuration. DynamoDB stream triggers require a configured stream. DynamoDB and Kinesis triggers start at the latest position. S3 triggers own the bucket notification configuration and default to the deployment account for the bucket owner. Supply an account ID if the owner differs. Use an input prefix if the function writes back to the source bucket. The queue delivery relationships own the queue policy for that queue. Merge custom statements separately using manual configuration. HTTP route generation is for a separately configured HTTP API without an OpenAPI body or quick-create target.

The coverage report lists every variant, its named matches, and the counts of fields available for manual binding. The audit covers the full pinned catalog and also emits a structural Terraform fixture for each registered resource-to-resource field binding. Named integrations have a separate concrete fixture. API permissions, account prerequisites, and integrations absent from the registry still need service-specific configuration.

## Extend the registry

Account IDs that can refer to the deployment account use one `aws_caller_identity` lookup when omitted. The compiler preserves explicit values and fills nested fields only inside blocks you configure. Account defaults do not select an invited member, enable administrator delegation, grant access to an unspecified principal, or choose a cross-account replication destination. The audit in [account-defaults.ts](account-defaults.ts) records each account-like field in the pinned provider schema, and the test suite checks for unreviewed fields after schema updates.

1. Add AWS resource names under the catalog service key in [aws-targets.json](aws-targets.json). Where there is no practical mapping, keep the service available for diagrams. Add an explicit omission reason in [catalog.ts](catalog.ts) when it helps explain the specific limitation.
2. Initialize Terraform with the exact AWS provider version in [catalog.ts](catalog.ts), save the output of `terraform providers schema -json`, then run `node scripts/generate-aws-schema.cjs path/to/schema.json` from the repository root.
3. Run `npm test` for compiler and graph regressions. Run `npm run test:terraform` with Terraform 1.17.2 to match CI. The suite validates every mapped resource structurally with placeholder inputs, plus the starter, multi-service, and pinned-module exports. Add a fixture override in `scripts/test-terraform.cjs` for provider constraints missing from the schema.

Add reusable field rules and variant pairs in [relationships.ts](relationships.ts). Add composite Terraform effects in [relationship-effects.ts](relationship-effects.ts) and update the generated AWS schema if the effect emits another resource type. Add fixture coverage for new effect types. CI publishes reports for the service and relationship catalogs. Structural validation checks configuration shape, and deployment plans additionally depend on real values, AWS account prerequisites, and regional service availability.

