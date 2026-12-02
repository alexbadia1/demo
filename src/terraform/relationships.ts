import { coverage, modules, variantSchema, writable } from './catalog';

export interface Endpoint {
  type: string;
  mode: string;
}

interface ReferenceRule {
  source: string;
  output: string;
  inputs: string[];
  consumers?: string[];
  collection?: boolean;
}

const rule = (source: string, output: string, inputs: string, consumers?: string): ReferenceRule => ({
  source: 'aws_' + source, output, inputs: inputs.split(' '), consumers: consumers?.split(' ').map((type) => 'aws_' + type),
});

// Input names that are unambiguous across the catalog can share a rule. Generic names
// such as role, name, and target_arn require an explicit consumer allowlist.
const references: ReferenceRule[] = [
  rule('vpc', 'id', 'vpc_id'),
  rule('subnet', 'id', 'subnet_id'),
  { ...rule('subnet', 'id', 'subnets', 'lb ec2_transit_gateway_vpc_attachment'), collection: true },
  { ...rule('subnet', 'id', 'subnet_ids', 'db_subnet_group elasticache_subnet_group memorydb_subnet_group dms_replication_subnet_group redshift_subnet_group eks_node_group docdb_subnet_group neptune_subnet_group'), collection: true },
  { ...rule('security_group', 'id', 'security_groups', 'lb launch_template'), collection: true },
  { ...rule('security_group', 'id', 'vpc_security_group_ids', 'instance db_instance rds_cluster docdb_cluster neptune_cluster redshift_cluster elasticache_replication_group dms_replication_instance'), collection: true },
  rule('security_group', 'id', 'security_group_id source_security_group_id referenced_security_group_id'),
  rule('route_table', 'id', 'route_table_id'),
  rule('internet_gateway', 'id', 'internet_gateway_id'),
  rule('nat_gateway', 'id', 'nat_gateway_id'),
  rule('eip', 'id', 'allocation_id eip_allocation_id'),
  rule('network_interface', 'id', 'network_interface_id'),
  rule('vpc_endpoint', 'id', 'vpc_endpoint_id'),
  rule('vpc_endpoint_service', 'service_name', 'service_name', 'vpc_endpoint'),
  rule('ec2_transit_gateway', 'id', 'transit_gateway_id'),
  rule('ec2_transit_gateway_vpc_attachment', 'id', 'transit_gateway_attachment_id'),
  rule('customer_gateway', 'id', 'customer_gateway_id'),
  rule('vpn_gateway', 'id', 'vpn_gateway_id'),
  rule('lb', 'arn', 'load_balancer_arn'),
  rule('lb_listener', 'arn', 'listener_arn'),
  rule('lb_target_group', 'arn', 'target_group_arn'),
  rule('acm_certificate', 'arn', 'certificate_arn', 'lb_listener lb_listener_certificate ec2_client_vpn_endpoint apigatewayv2_domain_name'),
  rule('route53_zone', 'zone_id', 'zone_id hosted_zone_id', 'route53_record'),
  rule('iam_role', 'arn', 'role_arn execution_role_arn task_role_arn service_role_arn access_role_arn iam_role_arn monitoring_role_arn'),
  rule('iam_role', 'arn', 'role', 'lambda_function glue_job glue_crawler ecs_task_definition sfn_state_machine'),
  rule('iam_role', 'name', 'role', 'iam_role_policy iam_role_policy_attachment iam_instance_profile'),
  rule('iam_policy', 'arn', 'policy_arn', 'iam_role_policy_attachment iam_group_policy_attachment iam_user_policy_attachment'),
  rule('iam_instance_profile', 'name', 'iam_instance_profile', 'instance spot_instance_request'),
  rule('kms_key', 'arn', 'kms_key_arn kms_key_id kms_master_key_id kms_master_key_arn sse_kms_key_arn performance_insights_kms_key_id master_user_secret_kms_key_id'),
  rule('kms_key', 'id', 'target_key_id', 'kms_alias'),
  rule('s3_bucket', 'id', 'bucket', 's3_object s3_bucket_policy s3_bucket_website_configuration s3_bucket_versioning s3_bucket_public_access_block athena_database'),
  rule('s3_bucket', 'id', 's3_bucket s3_bucket_name'),
  rule('s3_bucket', 'arn', 'bucket_arn s3_bucket_arn'),
  { source: 'module:s3-bucket', output: 's3_bucket_arn', inputs: ['bucket_arn', 's3_bucket_arn'] },
  { source: 'module:s3-bucket', output: 's3_bucket_id', inputs: ['s3_bucket', 's3_bucket_name'] },
  rule('dynamodb_table', 'name', 'table_name', 'dynamodb_table_item dynamodb_table_replica'),
  rule('efs_file_system', 'id', 'file_system_id', 'efs_mount_target efs_access_point'),
  rule('ebs_volume', 'id', 'volume_id', 'volume_attachment ebs_snapshot'),
  rule('ebs_snapshot', 'id', 'snapshot_id', 'ebs_volume'),
  rule('db_subnet_group', 'name', 'db_subnet_group_name'),
  rule('db_parameter_group', 'name', 'parameter_group_name', 'db_instance'),
  rule('rds_cluster', 'id', 'cluster_identifier', 'rds_cluster_instance'),
  rule('neptune_cluster', 'id', 'cluster_identifier', 'neptune_cluster_instance'),
  rule('docdb_cluster', 'id', 'cluster_identifier', 'docdb_cluster_instance'),
  rule('elasticache_subnet_group', 'name', 'subnet_group_name', 'elasticache_replication_group'),
  rule('memorydb_subnet_group', 'name', 'subnet_group_name', 'memorydb_cluster'),
  rule('dms_replication_subnet_group', 'id', 'replication_subnet_group_id', 'dms_replication_instance'),
  rule('ecs_cluster', 'arn', 'cluster', 'ecs_service'),
  rule('ecs_task_definition', 'arn', 'task_definition', 'ecs_service'),
  rule('eks_cluster', 'name', 'cluster_name', 'eks_node_group eks_addon'),
  rule('ecr_repository', 'name', 'repository', 'ecr_lifecycle_policy'),
  rule('lambda_function', 'arn', 'function_name', 'lambda_event_source_mapping lambda_permission'),
  rule('sns_topic', 'arn', 'topic_arn', 'sns_topic_subscription'),
  rule('sqs_queue', 'url', 'queue_url'),
  rule('apigatewayv2_api', 'id', 'api_id', 'apigatewayv2_integration apigatewayv2_route apigatewayv2_stage'),
  rule('api_gateway_rest_api', 'id', 'rest_api_id', 'api_gateway_resource api_gateway_method api_gateway_integration'),
  rule('cloudwatch_event_bus', 'name', 'event_bus_name', 'cloudwatch_event_rule cloudwatch_event_target'),
  rule('cloudwatch_event_rule', 'name', 'rule', 'cloudwatch_event_target'),
  rule('kinesis_stream', 'arn', 'stream_arn', 'kinesis_stream_consumer'),
  rule('glue_catalog_database', 'name', 'database_name', 'glue_crawler glue_catalog_table'),
  rule('keyspaces_keyspace', 'name', 'keyspace_name', 'keyspaces_table'),
  rule('timestreamwrite_database', 'database_name', 'database_name', 'timestreamwrite_table'),
  rule('backup_vault', 'name', 'backup_vault_name', 'backup_vault_policy backup_vault_lock_configuration'),
  rule('backup_plan', 'id', 'plan_id', 'backup_selection'),
  rule('codeartifact_domain', 'domain', 'domain', 'codeartifact_repository'),
  rule('codedeploy_app', 'name', 'app_name', 'codedeploy_deployment_group'),
  rule('appconfig_application', 'id', 'application_id', 'appconfig_environment appconfig_configuration_profile'),
  rule('transfer_server', 'id', 'server_id', 'transfer_user'),
  rule('vpclattice_service', 'id', 'service_identifier', 'vpclattice_listener vpclattice_service_network_service_association'),
  rule('amplify_app', 'id', 'app_id', 'amplify_branch'),
  rule('cognito_user_pool', 'id', 'user_pool_id', 'cognito_user_pool_client'),
  rule('appsync_graphql_api', 'id', 'api_id', 'appsync_datasource'),
  rule('imagebuilder_image_recipe', 'arn', 'image_recipe_arn', 'imagebuilder_image_pipeline'),
  rule('servicecatalog_portfolio', 'id', 'portfolio_id', 'servicecatalog_product_portfolio_association'),
  rule('cloudwatch_log_group', 'arn', 'cloudwatch_log_group_arn', 'datasync_task storagegateway_gateway'),
  rule('directory_service_directory', 'id', 'directory_id', 'connect_instance workspaces_directory transfer_server'),
  rule('subnet', 'id', 'preferred_subnet_id', 'fsx_ontap_file_system fsx_openzfs_file_system fsx_windows_file_system'),
  rule('iam_role', 'name', 'domain_iam_role_name', 'db_instance rds_cluster'),
  rule('iam_role', 'arn', 'credentials_arn', 'apigatewayv2_api apigatewayv2_integration'),
  rule('acm_certificate', 'arn', 'certificate_arn', 'customer_gateway dms_endpoint'),
  rule('networkfirewall_firewall_policy', 'arn', 'firewall_policy_arn', 'networkfirewall_firewall'),
  rule('verifiedaccess_instance', 'id', 'verifiedaccess_instance_id', 'verifiedaccess_group'),
  rule('service_discovery_private_dns_namespace', 'id', 'namespace_id', 'service_discovery_service'),
  rule('s3_bucket', 'arn', 's3_bucket_arn', 'datasync_location_s3'),
  rule('datasync_location_s3', 'arn', 'source_location_arn destination_location_arn', 'datasync_task'),
];

export const readActions = ['GetItem', 'BatchGetItem', 'Query', 'Scan'].map((action) => 'dynamodb:' + action);
export const writeActions = ['PutItem', 'UpdateItem', 'DeleteItem', 'BatchWriteItem'].map((action) => 'dynamodb:' + action);
export const queueActions = ['ReceiveMessage', 'DeleteMessage', 'GetQueueAttributes'].map((action) => 'sqs:' + action);
export const streamActions = ['DescribeStream', 'GetRecords', 'GetShardIterator', 'ListStreams'].map((action) => 'dynamodb:' + action);

const kinesisActions = ['DescribeStream', 'DescribeStreamSummary', 'GetRecords', 'GetShardIterator', 'ListShards'].map((action) => 'kinesis:' + action);

export type Effect = 'reference' | 'list-reference' | 'depends' | 'dynamo' | 'sqs-trigger' | 'dynamo-trigger' | 'event-lambda' | 'sns-sqs' | 'event-sqs' | 'http-lambda' | 'kinesis-trigger' | 's3-lambda' | 'sns-lambda';
export interface RelationshipOption {
  id: string;
  label: string;
  description: string;
  effect: Effect;
  output?: string;
  input?: string;
  actions?: string[];
  settings?: Array<{ key: string; label: string; defaultValue: string }>;
}

const integrationOptions: Array<RelationshipOption & { from: string; to: string }> = [
  ...[
    { id: 'dynamo-read', label: 'Reads table items', actions: readActions },
    { id: 'dynamo-write', label: 'Writes table items', actions: writeActions },
    { id: 'dynamo-read-write', label: 'Reads and writes table items', actions: [...readActions, ...writeActions] },
  ].map((option) => ({
    ...option, effect: 'dynamo' as const, from: 'aws_lambda_function', to: 'aws_dynamodb_table',
    description: 'Adds the table name to Lambda and grants the execution role access to the table ARN.',
    settings: [{ key: 'environmentKey', label: 'Lambda environment variable', defaultValue: 'DYNAMODB_TABLE_NAME' }],
  })),
  { id: 'sqs-triggers-lambda', label: 'Triggers Lambda from queue', description: 'Creates an event source mapping and grants the Lambda execution role permission to poll this queue.', effect: 'sqs-trigger', from: 'aws_sqs_queue', to: 'aws_lambda_function', actions: queueActions },
  { id: 'dynamo-stream-triggers-lambda', label: 'Triggers Lambda from table stream', description: 'Creates an event source mapping for an enabled stream. Lambda starts reading new records after the mapping is created.', effect: 'dynamo-trigger', from: 'aws_dynamodb_table', to: 'aws_lambda_function', actions: streamActions },
  { id: 'kinesis-triggers-lambda', label: 'Triggers Lambda from stream',
    description: 'Creates a shared-throughput event source mapping and grants stream-scoped read permissions.',
    effect: 'kinesis-trigger', from: 'aws_kinesis_stream', to: 'aws_lambda_function', actions: kinesisActions },
  { id: 's3-object-created-invokes-lambda', label: 'Invokes Lambda when an object is created',
    description: 'Creates a bucket notification and grants invocation to the specified bucket and account.',
    effect: 's3-lambda', from: 'aws_s3_bucket', to: 'aws_lambda_function', actions: ['lambda:InvokeFunction'],
    settings: [
      { key: 'accountId', label: 'Bucket owner account ID (optional)', defaultValue: 'Use deployment account' },
      { key: 'prefix', label: 'Object key prefix', defaultValue: '' },
    ] },
  { id: 'sns-invokes-lambda', label: 'Invokes Lambda on topic messages',
    description: 'Creates an SNS subscription and grants invocation to this topic.',
    effect: 'sns-lambda', from: 'aws_sns_topic', to: 'aws_lambda_function', actions: ['lambda:InvokeFunction'] },
  { id: 'event-rule-invokes-lambda', label: 'Invokes Lambda on matching events', description: 'Adds a rule target and grants this EventBridge rule permission to invoke the function.', effect: 'event-lambda', from: 'aws_cloudwatch_event_rule', to: 'aws_lambda_function' },
  { id: 'event-rule-delivers-to-sqs', label: 'Delivers matching events to queue',
    description: 'Adds an EventBridge target and a queue policy restricted to this rule.',
    effect: 'event-sqs', from: 'aws_cloudwatch_event_rule', to: 'aws_sqs_queue', actions: ['sqs:SendMessage'],
    settings: [{ key: 'messageGroup', label: 'FIFO message group', defaultValue: '' }] },
  { id: 'http-api-invokes-lambda', label: 'Routes HTTP requests to Lambda',
    description: 'Creates a Lambda proxy integration, an IAM-authenticated route, and a default stage.',
    effect: 'http-lambda', from: 'aws_apigatewayv2_api', to: 'aws_lambda_function', actions: ['lambda:InvokeFunction'],
    settings: [{ key: 'routeKey', label: 'HTTP route', defaultValue: '$default' }] },
  { id: 'sns-delivers-to-sqs', label: 'Delivers topic messages to queue', description: 'Creates an SNS subscription and a queue policy restricted to this topic.', effect: 'sns-sqs', from: 'aws_sns_topic', to: 'aws_sqs_queue', actions: ['sqs:SendMessage'] },
];

export function relationshipOptions(source: Endpoint, target: Endpoint): RelationshipOption[] {
  if (source.mode !== 'resource' || target.mode !== 'resource') return [];
  const sourceFields = variantSchema(source.type)?.attributes;
  const targetFields = variantSchema(target.type)?.attributes;
  if (!sourceFields || !targetFields) return [];
  const options: RelationshipOption[] = [];
  for (const entry of references) {
    if (entry.source !== source.type || (entry.consumers && !entry.consumers.includes(target.type))) continue;
    const output = sourceFields[entry.output];
    if (!output?.type || output.sensitive) continue;
    for (const input of entry.inputs) {
      const field = targetFields[input];
      if (!field || !writable(field)) continue;
      const expected = entry.collection && Array.isArray(field.type) && ['list', 'set'].includes(field.type[0]) ? field.type[1] : field.type;
      if ((entry.collection && expected === field.type) || JSON.stringify(expected) !== JSON.stringify(output.type)) continue;
      const id = (entry.collection ? 'list-reference:' : 'reference:') + entry.output + ':' + input;
      if (!options.some((option) => option.id === id)) options.push({
        id, label: (entry.collection ? 'Add to ' : 'Set ') + input.replace(/_/g, ' '),
        description: (entry.collection ? 'Adds ' : 'Binds ') + entry.output + ' to ' + input + '.',
        effect: entry.collection ? 'list-reference' : 'reference', output: entry.output, input,
      });
    }
  }
  options.unshift(...integrationOptions.filter(({ from, to }) => from === source.type && to === target.type));
  if (!modules[target.type]) options.push({
    id: 'depends-on', label: 'Create destination after source', description: 'Adds an explicit Terraform dependency to the destination.',
    effect: 'depends',
  });
  return options;
}

export function relationshipCoverage() {
  const types = Array.from(new Set(coverage().flatMap((entry) => entry.types))).sort();
  const endpoint = (type: string) => ({ type, mode: 'resource' });
  const results = types.map((type) => {
    const fields = Object.values(variantSchema(type).attributes);
    return {
      type, outgoing: 0, incoming: 0,
      manualOutputs: fields.filter((field) => field.type && !field.sensitive).length,
      manualInputs: fields.filter((field) => field.type && writable(field)).length,
      explicitOrderingTarget: !modules[type],
    };
  });
  const pairs: Array<{ source: string; target: string; relationships: string[] }> = [];
  results.forEach((source) => results.forEach((target) => {
    const options = relationshipOptions(endpoint(source.type), endpoint(target.type)).filter((option) => option.effect !== 'depends');
    if (!options.length) return;
    source.outgoing += options.length;
    target.incoming += options.length;
    pairs.push({ source: source.type, target: target.type, relationships: options.map((option) => option.id) });
  }));
  return {
    variants: results.map((entry) => ({
      ...entry,
      ...(entry.incoming || entry.outgoing ? {} : { reason: 'No named relationship in the registry for this variant' }),
    })),
    pairs,
  };
}

