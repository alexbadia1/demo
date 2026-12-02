import { record } from './hcl';
import type { Expression } from './hcl';

interface AccountRule {
  path: string;
  collection?: boolean;
  when?: (fields: Record<string, unknown>) => boolean;
}

const hasValue = (value: unknown) => value !== undefined && value !== null && (typeof value !== 'string' || value.trim() !== '');

export const accountRules: Record<string, AccountRule[]> = {
  aws_athena_database: [{ path: 'expected_bucket_owner' }],
  aws_athena_workgroup: [{ path: 'configuration.result_configuration.expected_bucket_owner' }],
  aws_budgets_budget: [{ path: 'account_id' }],
  aws_cloudwatch_metric_alarm: [{ path: 'metric_query.account_id', when: (query) => !hasValue(query.expression) }],
  aws_codeartifact_repository: [{ path: 'domain_owner' }],
  aws_dynamodb_table: [{ path: 'import_table.s3_bucket_source.bucket_owner' }],
  aws_fms_admin_account: [{ path: 'account_id' }],
  aws_glue_catalog_database: [{ path: 'catalog_id' }, { path: 'target_database.catalog_id' }],
  aws_inspector2_enabler: [{ path: 'account_ids', collection: true }],
  aws_kinesis_firehose_delivery_stream: [{ path: 'extended_s3_configuration.data_format_conversion_configuration.schema_configuration.catalog_id' }],
  aws_lambda_permission: [{
    path: 'source_account',
    when: ({ principal }) => typeof principal === 'string' && /^(s3|ses)\.amazonaws\.com(\.cn)?$/.test(principal),
  }],
  aws_quicksight_data_source: [{ path: 'aws_account_id' }],
  aws_quicksight_group: [{ path: 'aws_account_id' }],
  aws_redshift_cluster: [{
    path: 'owner_account',
    when: (values) => hasValue(values.snapshot_identifier) && !hasValue(values.snapshot_arn),
  }],
  aws_s3_bucket_versioning: [{ path: 'expected_bucket_owner' }],
  aws_s3_bucket_website_configuration: [{ path: 'expected_bucket_owner' }],
};

// Each account-like field in the pinned schema is either defaulted above or reviewed here.
export const accountExclusions: Record<string, string> = {
  'aws_auditmanager_account_registration.delegated_admin_account': 'Enables separate administrator delegation.',
  'aws_batch_job_definition.eks_properties.pod_properties.service_account_name': 'Kubernetes service account name.',
  'aws_cleanrooms_collaboration.member.account_id': 'Invited collaborator, separate from the creator.',
  'aws_cloud9_environment_ec2.owner_arn': 'IAM principal ARN.',
  'aws_cloudformation_stack_set.auto_deployment.retain_stacks_on_account_removal': 'Boolean.',
  'aws_codebuild_project.artifacts.bucket_owner_access': 'S3 ownership access mode.',
  'aws_codebuild_project.logs_config.s3_logs.bucket_owner_access': 'S3 ownership access mode.',
  'aws_codebuild_project.secondary_artifacts.bucket_owner_access': 'S3 ownership access mode.',
  'aws_codepipeline.stage.action.owner': 'Action publisher enum.',
  'aws_codepipeline.stage.before_entry.condition.rule.rule_type_id.owner': 'Rule publisher enum.',
  'aws_codepipeline.stage.on_failure.condition.rule.rule_type_id.owner': 'Rule publisher enum.',
  'aws_codepipeline.stage.on_success.condition.rule.rule_type_id.owner': 'Rule publisher enum.',
  'aws_cognito_user_pool.email_configuration.email_sending_account': 'Email sending mode.',
  'aws_computeoptimizer_enrollment_status.include_member_accounts': 'Boolean.',
  'aws_config_config_rule.source.owner': 'Config rule source enum.',
  'aws_emr_cluster.kerberos_attributes.cross_realm_trust_principal_password': 'Password.',
  'aws_fis_experiment_template.experiment_options.account_targeting': 'Targeting mode.',
  'aws_glue_catalog_database.create_table_default_permission.principal.data_lake_principal_identifier': 'Permission principal.',
  'aws_glue_crawler.lake_formation_configuration.account_id': 'Cross-account crawl setting. Omission uses the local account.',
  'aws_glue_job.source_control_details.owner': 'Source repository owner.',
  'aws_grafana_workspace.account_access_type': 'Account access mode.',
  'aws_kinesis_firehose_delivery_stream.snowflake_configuration.account_url': 'Snowflake account URL.',
  'aws_lambda_permission.principal': 'Invocation principal, which can be an account, role or service.',
  'aws_lambda_permission.principal_org_id': 'AWS Organizations ID.',
  'aws_mq_broker.ldap_server_metadata.service_account_password': 'LDAP password.',
  'aws_mq_broker.ldap_server_metadata.service_account_username': 'LDAP username.',
  'aws_quicksight_data_source.parameters.presto.catalog': 'Presto catalog name.',
  'aws_quicksight_data_source.permission.principal': 'QuickSight principal ARN.',
  'aws_ram_resource_share.allow_external_principals': 'Boolean.',
  'aws_s3_bucket.replication_configuration.rules.destination.account_id': 'Cross-account ownership translation requires the destination account.',
  'aws_s3_bucket.replication_configuration.rules.destination.access_control_translation.owner': 'Ownership translation mode.',
  'aws_sagemaker_domain.default_user_settings.canvas_app_settings.model_register_settings.cross_account_model_register_role_arn': 'Explicit cross-account IAM role.',
  'aws_sagemaker_domain.domain_settings.docker_settings.vpc_only_trusted_accounts': 'Additional trusted ECR accounts.',
  'aws_servicecatalog_product.owner': 'Product owner display name.',
  'aws_vpc_endpoint_service.allowed_principals': 'Explicit access grants to principal ARNs.',
  'aws_workspaces_directory.active_directory_config.service_account_secret_arn': 'LDAP credential secret ARN.',
};

export function applyAccountDefaults(type: string, values: Record<string, unknown>, deploymentAccount: () => Expression) {
  function visit(value: unknown, path: string[], rule: AccountRule): unknown {
    if (Array.isArray(value)) return value.map((item) => visit(item, path, rule));
    if (!record(value)) return value;
    const [key, ...rest] = path;
    if (rest.length) {
      return value[key] === undefined ? value : { ...value, [key]: visit(value[key], rest, rule) };
    }
    if (hasValue(value[key]) || (rule.when && !rule.when(value))) return value;
    const account = deploymentAccount();
    return { ...value, [key]: rule.collection ? [account] : account };
  }

  return (accountRules[type] ?? []).reduce((result, rule) =>
    visit(result, rule.path.split('.'), rule) as Record<string, unknown>, values);
}
