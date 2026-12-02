const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', 'src', 'terraform');
const targets = require(path.join(root, 'aws-targets.json'));
const source = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const resources = source.provider_schemas['registry.terraform.io/hashicorp/aws'].resource_schemas;

function compact(block) {
  return {
    attributes: Object.fromEntries(Object.entries(block.attributes ?? {}).map(([key, value]) => [
      key, {
        ...(value.type ? { type: value.type } : {}),
        ...(value.required ? { required: true } : {}),
        ...(value.optional ? { optional: true } : {}),
        ...(value.computed ? { computed: true } : {}),
        ...(value.sensitive ? { sensitive: true } : {}),
        ...(value.nested_type ? { nested: { mode: value.nested_type.nesting_mode, ...compact(value.nested_type) } } : {}),
      },
    ])),
    blocks: Object.fromEntries(Object.entries(block.block_types ?? {}).map(([key, value]) => [
      key, { mode: value.nesting_mode, ...(value.min_items ? { min: value.min_items } : {}), ...(value.max_items ? { max: value.max_items } : {}), ...compact(value.block) },
    ])),
  };
}

const types = [...new Set(Object.values(targets).flat().concat([
  'aws_s3_object', 'aws_s3_bucket_website_configuration',
  'aws_s3_bucket_public_access_block', 'aws_s3_bucket_policy', 'aws_s3_bucket_versioning',
  'aws_cloudfront_origin_access_control', 'aws_acm_certificate_validation',
  'aws_iam_role_policy', 'aws_sqs_queue_policy', 'aws_apigatewayv2_stage', 'aws_s3_bucket_notification',
]))].sort();
const missing = types.filter((type) => !resources[type]);
if (missing.length) console.error('Missing provider resources:', missing.join(', '));
const schema = Object.fromEntries(types.filter((type) => resources[type]).map((type) => [type, compact(resources[type].block)]));
fs.writeFileSync(path.join(root, 'aws-provider-schema.json'), JSON.stringify(schema) + '\n');
