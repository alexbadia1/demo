export interface FieldHint {
  required?: boolean;
  label?: string;
  help?: string;
  choices?: Record<string, string>;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  slider?: boolean;
  json?: boolean;
  common?: boolean;
  showWhen?: (values: Record<string, unknown>) => boolean;
}

// Constraints and choices documented for the pinned AWS provider.
export const fieldHints: Record<string, Record<string, FieldHint>> = {
  aws_s3_bucket: {
    bucket: { label: 'Bucket name', common: true },
    bucket_prefix: { label: 'Bucket name prefix', common: true },
    force_destroy: { label: 'Delete objects when destroying the bucket', common: true },
  },
  aws_sqs_queue: {
    name: { label: 'Queue name', common: true },
    fifo_queue: { label: 'FIFO queue', common: true },
    content_based_deduplication: { label: 'Content-based deduplication', common: true, showWhen: (v) => v.fifo_queue === true },
    delay_seconds: { label: 'Delivery delay', min: 0, max: 900, step: 1, unit: 'seconds', slider: true, common: true },
    visibility_timeout_seconds: { label: 'Visibility timeout', min: 0, max: 43200, step: 1, unit: 'seconds' },
    policy: { label: 'Queue policy', json: true },
    redrive_policy: { label: 'Dead-letter queue policy', json: true },
  },
  aws_dynamodb_table: {
    billing_mode: { label: 'Billing mode', common: true, choices: { PAY_PER_REQUEST: 'On demand', PROVISIONED: 'Provisioned' } },
    read_capacity: { label: 'Read capacity', step: 1, unit: 'units', common: true, showWhen: (v) => v.billing_mode !== 'PAY_PER_REQUEST' },
    write_capacity: { label: 'Write capacity', step: 1, unit: 'units', common: true, showWhen: (v) => v.billing_mode !== 'PAY_PER_REQUEST' },
    table_class: { choices: { STANDARD: 'Standard', STANDARD_INFREQUENT_ACCESS: 'Standard infrequent access' } },
    attribute: { label: 'Key attributes', common: true },
    'attribute.type': { choices: { S: 'String', N: 'Number', B: 'Binary' } },
  },
  aws_vpc: {
    cidr_block: { label: 'IPv4 CIDR block', help: 'For example, 10.0.0.0/16.', common: true },
    instance_tenancy: { label: 'Instance tenancy', choices: { default: 'Default', dedicated: 'Dedicated' }, common: true },
    enable_dns_support: { label: 'DNS resolution', common: true },
    enable_dns_hostnames: { label: 'DNS hostnames', common: true },
  },
  aws_lambda_function: {
    role: { label: 'Execution role ARN', required: false, help: 'Leave blank to generate a role, or supply an ARN or connect an IAM role.' },
    package_type: { label: 'Deployment package', choices: { Zip: 'ZIP archive', Image: 'Container image' }, common: true },
    runtime: { common: true, showWhen: (v) => v.package_type !== 'Image' },
    handler: { common: true, showWhen: (v) => v.package_type !== 'Image' },
    filename: { label: 'Local ZIP file', common: true, showWhen: (v) => v.package_type !== 'Image' },
    s3_bucket: { label: 'ZIP file bucket', common: true, showWhen: (v) => v.package_type !== 'Image' },
    s3_key: { label: 'ZIP file object key', common: true, showWhen: (v) => v.package_type !== 'Image' },
    'architectures.*': { choices: { x86_64: 'x86-64', arm64: 'Arm 64-bit' } },
    image_uri: { label: 'Container image URI', help: 'Enter the URI of your Lambda-compatible image in Amazon ECR.', common: true, showWhen: (v) => v.package_type === 'Image' },
    timeout: { label: 'Timeout', min: 1, max: 900, step: 1, unit: 'seconds', slider: true, common: true },
    memory_size: { label: 'Memory', min: 128, max: 10240, step: 1, unit: 'MB', common: true },
  },
  aws_sfn_state_machine: {
    definition: { label: 'State machine definition', json: true },
  },
  aws_iam_policy: {
    policy: { json: true },
  },
  aws_iam_role: {
    assume_role_policy: { json: true },
  },
};

