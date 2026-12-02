const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  return resolve.call(this, name.startsWith('@/') ? path.join(root, 'src', name.slice(2)) : name, ...args);
};
const loadTypeScript = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  });
  module._compile(outputText, filename);
};

require.extensions['.ts'] = loadTypeScript;
require.extensions['.tsx'] = loadTypeScript;

const handler = require('../src/pages/api/terraform').default;
const { compileGraph, parseGraph } = require('../src/terraform/compiler');
const { coverage, resources, modules } = require('../src/terraform/catalog');
const { Expression, body } = require('../src/terraform/hcl');
const { accountExclusions, accountRules, applyAccountDefaults } = require('../src/terraform/account-defaults');
const { relationshipOptions, relationshipCoverage } = require('../src/terraform/relationships');
const { AWS_TEMPLATES } = require('../src/templates/aws');
const { captureDesign, createTemplate, deleteTemplate, listTemplates, readTemplate, starterDesign, updateTemplate } = require('../src/templates/library');
const { graphReducer, addGraphNode, addGraphEdge, removeGraphNode, loadDesign, setPositions, exportGraph } = require('../src/redux/designer/slice/graphSlice');

const graph = (nodes, edges = []) => ({ version: 1, region: 'us-east-2', nodes, edges });
const node = (category, service, values, type) => ({ category, service, settings: { type, values } });

const direct = graph({
  queue: node('Application-Integration', 'Simple-Queue-Service', { name: 'example-queue' }),
  topic: node('Application-Integration', 'Simple-Notification-Service', { name: 'example-topic' }),
  subscription: node('Application-Integration', 'Simple-Notification-Service', { protocol: 'sqs' }, 'aws_sns_topic_subscription'),
  registry: node('Containers', 'Elastic-Container-Registry', { name: 'example-repo' }),
  table: node('Database', 'DynamoDB', {
    name: 'example-table', billing_mode: 'PAY_PER_REQUEST', hash_key: 'pk', attribute: [{ name: 'pk', type: 'S' }],
  }),
  vpc: node('Networking-Content-Delivery', 'Virtual-Private-Cloud', { cidr_block: '10.0.0.0/16' }),
  subnet: node('Networking-Content-Delivery', 'public subnet', { cidr_block: '10.0.1.0/24' }),
  support: node('Customer-Enablement', 'Support', {}),
}, [
  { source: 'topic', target: 'subscription', bindings: [{ output: 'arn', input: 'topic_arn' }] },
  { source: 'queue', target: 'subscription', bindings: [{ output: 'arn', input: 'endpoint' }] },
  { source: 'vpc', target: 'subnet', bindings: [{ output: 'id', input: 'vpc_id' }] },
]);

const exportDir = process.argv[2];
function verify(name, input) {
  const result = compileGraph(parseGraph(input));
  assert.deepEqual(result.errors, [], name + ': ' + JSON.stringify(result.errors));
  assert.ok(result.terraformConfig);
  if (exportDir) {
    const directory = path.join(exportDir, name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'main.tf'), result.terraformConfig);
  }
  return result;
}

function api(method, requestBody) {
  const response = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(result) { this.body = result; return this; },
  };
  return handler({ method, body: requestBody }, response);
}
assert.equal(api('GET').headers.Allow, 'POST');
assert.equal(api('POST', {}).code, 400);
assert.equal(api('POST', graph({})).code, 422);
const response = api('POST', direct);
assert.equal(response.code, 200);

const standard = verify('direct', direct);
assert.equal(response.body.terraformConfig, standard.terraformConfig);
assert.match(standard.terraformConfig, /endpoint = aws_sqs_queue.node_queue.arn/);
assert.match(standard.terraformConfig, /vpc_id = aws_vpc.node_vpc.id/);
assert.equal(standard.omitted.length, 1);
assert.equal(compileGraph(graph(Object.fromEntries(Object.entries(direct.nodes).reverse()), [...direct.edges].reverse())).terraformConfig, standard.terraformConfig);

for (const [index, key] of ['S3', 'S3+CloudFront', 'S3+CloudFront+Route53'].entries()) {
  const template = AWS_TEMPLATES[key];
  const design = template.graphBuilder();
  let state;
  for (const item of design.graphNodes) state = graphReducer(state, addGraphNode(item));
  for (const edge of design.graphEdges) state = graphReducer(state, addGraphEdge(edge));
  const input = exportGraph(state, 'us-east-2');
  const result = verify('preset-' + index, input);
  assert.match(result.terraformConfig, /aws_s3_bucket_policy/);
  if (index === 0) assert.doesNotMatch(result.terraformConfig, /s3:\*/);
  if (index === 1) assert.match(result.terraformConfig, /domain_name = aws_s3_bucket\.[\w-]+\.bucket_regional_domain_name/);
  if (index === 2) assert.match(result.terraformConfig, /aws_acm_certificate_validation/);
  for (const source of design.graphNodes) {
    const updated = graphReducer(state, removeGraphNode(source.nodeId));
    assert.ok(Object.values(updated.graphEdges).every((edge) => edge.source !== source.nodeId && edge.target !== source.nodeId));
  }
}

const appStarters = [
  ['Serverless API', 'serverless-api', /authorization_type = "AWS_IAM"/],
  ['Background Job Worker', 'background-worker', /resource "aws_lambda_event_source_mapping"/],
  ['File Upload Processor', 'file-processor', /filter_prefix = "incoming\/"/],
];
for (const [title, file, expected] of appStarters) {
  const design = starterDesign(AWS_TEMPLATES[title]);
  const input = exportGraph(design, 'us-east-2');
  const [lambdaId, lambda] = Object.entries(input.nodes).find(([, { service }]) => service === 'Lambda');
  assert.equal(lambda.settings.values.image_uri, '123456789012.dkr.ecr.us-east-2.amazonaws.com/helloworld:v1');
  const missingImage = { ...lambda, settings: { ...lambda.settings, values: { ...lambda.settings.values, image_uri: undefined } } };
  const incomplete = { ...input, nodes: { ...input.nodes, [lambdaId]: missingImage } };
  assert.ok(compileGraph(incomplete).errors.some(({ message }) => /container image URI/.test(message)));
  const upload = input.edges.find(({ relationship }) => relationship === 's3-object-created-invokes-lambda');
  if (upload) {
    const invalidAccount = { ...input, edges: input.edges.map((edge) => edge === upload
      ? { ...edge, settings: { ...edge.settings, accountId: 'invalid' } } : edge) };
    assert.ok(compileGraph(invalidAccount).errors.some(({ message }) => /12-digit bucket owner account ID/.test(message)));
  }
  const result = verify('starter-' + file, input);
  assert.match(result.terraformConfig, expected);
  assert.match(result.terraformConfig, /role = aws_iam_role\.[\w-]+\.arn/);
  assert.match(result.terraformConfig, /memory_size = 128/);
  assert.match(result.terraformConfig, /timeout = 3/);
  assert.doesNotMatch(result.terraformConfig, /resource "aws_iam_role" "[^"]+_execution"/);
  if (upload) {
    assert.match(result.terraformConfig, /data "aws_caller_identity" "stratus_current" \{\}/);
    assert.match(result.terraformConfig, /source_account = data\.aws_caller_identity\.stratus_current\.account_id/);
  }
  if (file === 'serverless-api') assert.match(result.terraformConfig, /"DYNAMODB_TABLE_NAME" = aws_dynamodb_table\./);
}

const lambdaDefaults = graph({
  function: node('Compute', 'Lambda', {
    function_name: 'default-role-test', package_type: 'Image',
    image_uri: '123456789012.dkr.ecr.us-east-2.amazonaws.com/helloworld:v1',
  }),
});
const defaultLambda = verify('lambda-defaults', lambdaDefaults);
assert.match(defaultLambda.terraformConfig, /role = aws_iam_role\.node_function_execution\.arn/);
assert.match(defaultLambda.terraformConfig, /memory_size = 128/);
assert.match(defaultLambda.terraformConfig, /timeout = 3/);
const configuredLambda = {
  ...lambdaDefaults.nodes.function, settings: { values: {
    ...lambdaDefaults.nodes.function.settings.values,
    memory_size: 512, timeout: 30, role: 'arn:aws:iam::123456789012:role/existing-lambda',
  } },
};
const overridden = compileGraph(graph({ function: configuredLambda })).terraformConfig;
assert.match(overridden, /memory_size = 512/);
assert.match(overridden, /timeout = 30/);
assert.doesNotMatch(overridden, /resource "aws_iam_role"/);

const legacy = verify('legacy', {
  graphServices: {
    bucket: { category: 'Storage', id: 'Simple-Storage-Service', config: { bucket_name: { value: 'legacy-bucket' } } },
  },
  graphEdges: {},
});
assert.match(legacy.terraformConfig, /resource "aws_s3_bucket" "legacy-bucket"/);

const moduleFixture = verify('module', graph({
  bucket: node('Storage', 'Simple-Storage-Service', { bucket: 'stratus-example-project' }, 'module:s3-bucket'),
}));
assert.match(moduleFixture.terraformConfig, /module "node_bucket"/);
assert.match(moduleFixture.terraformConfig, /version = "4\.11\.0"/);

const relationshipNodes = {
  ...direct.nodes,
  files: node('Storage', 'Simple-Storage-Service', { bucket: 'example-edge-fixture-bucket' }),
  stream: node('Analytics', 'Kinesis-Data-Streams', { name: 'example-edge-stream', shard_count: 1 }),
  subnetB: node('Networking-Content-Delivery', 'private subnet', { cidr_block: '10.0.2.0/24' }),
  subnetGroup: node('Database', 'RDS', { name: 'sample-subnet-group' }, 'aws_db_subnet_group'),
  role: node('Security-Identity-Compliance', 'Identity-and-Access-Management', {
    name: 'demo-edge-lambda',
    assume_role_policy: JSON.stringify({ Version: '2012-10-17', Statement: [
      { Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } },
    ] }),
  }),
  lambda: node('Compute', 'Lambda', {
    function_name: 'edge-demo', package_type: 'Image',
    image_uri: '123456789012.dkr.ecr.us-east-2.amazonaws.com/example:latest',
    environment: [{ variables: { STAGE: 'test' } }],
  }),
  event: node('Application-Integration', 'EventBridge', {
    name: 'sample-rule', schedule_expression: 'rate(5 minutes)',
  }, 'aws_cloudwatch_event_rule'),
  api: node('Application-Integration', 'API-Gateway', {
    name: 'sample-http-api', protocol_type: 'HTTP',
  }),
};
relationshipNodes.table = {
  ...relationshipNodes.table, settings: { values: {
    ...relationshipNodes.table.settings.values, stream_enabled: true, stream_view_type: 'NEW_IMAGE',
  } },
};
const relation = (source, target, relationship, settings) => ({ source, target, relationship, settings });
const namedEdges = [
  relation('vpc', 'subnet', 'reference:id:vpc_id'),
  relation('vpc', 'subnetB', 'reference:id:vpc_id'),
  relation('subnet', 'subnetGroup', 'list-reference:id:subnet_ids'),
  relation('subnetB', 'subnetGroup', 'list-reference:id:subnet_ids'),
  relation('role', 'lambda', 'reference:arn:role'),
  relation('lambda', 'table', 'dynamo-read', { environmentKey: 'ITEM_TABLE' }),
  relation('table', 'lambda', 'dynamo-stream-triggers-lambda'),
  relation('queue', 'lambda', 'sqs-triggers-lambda'),
  relation('stream', 'lambda', 'kinesis-triggers-lambda'),
  relation('files', 'lambda', 's3-object-created-invokes-lambda', { accountId: '123456789012', prefix: 'input/' }),
  relation('topic', 'lambda', 'sns-invokes-lambda'),
  relation('topic', 'queue', 'sns-delivers-to-sqs'),
  relation('event', 'lambda', 'event-rule-invokes-lambda'),
  relation('event', 'queue', 'event-rule-delivers-to-sqs'),
  relation('api', 'lambda', 'http-api-invokes-lambda', { routeKey: 'GET /items' }),
  relation('registry', 'topic', 'depends-on'),
];
delete relationshipNodes.subscription;
const namedGraph = graph(relationshipNodes, namedEdges);
const named = verify('relationships', namedGraph).terraformConfig;
assert.match(named, /"ITEM_TABLE" = aws_dynamodb_table.node_table.name/);
assert.match(named, /"STAGE" = "test"/);
assert.match(named, /"dynamodb:GetItem"/);
assert.doesNotMatch(named, /"dynamodb:PutItem"/);
assert.equal((named.match(/resource "aws_sqs_queue_policy"/g) ?? []).length, 1);
assert.match(named, /"aws:SourceArn" = aws_sns_topic.node_topic.arn/);
assert.match(named, /"aws:SourceArn" = aws_cloudwatch_event_rule.node_event.arn/);
assert.match(named, /source_account = "123456789012"/);
assert.match(named, /"kinesis:ListShards"/);
assert.match(named, /protocol = "lambda"/);
assert.match(named, /authorization_type = "AWS_IAM"/);
assert.match(named, /subnet_ids = \[aws_subnet.node_subnet.id, aws_subnet.node_subnetB.id\]/);
assert.equal(compileGraph(graph(relationshipNodes, [...namedEdges].reverse())).terraformConfig, named);
assert.match(compileGraph(graph(relationshipNodes, [...namedEdges, relation('queue', 'table', 'dynamo-read')])).errors[0].message, /incompatible/);
assert.ok(compileGraph(graph(relationshipNodes, [...namedEdges, relation('lambda', 'table', 'depends-on')])).errors.some((error) => /cycle/.test(error.message)));
assert.ok(compileGraph(graph(relationshipNodes, [...namedEdges, relation('lambda', 'table', 'dynamo-write', { environmentKey: 'ITEM_TABLE' })])).errors.some((error) => /already defines/.test(error.message)));
const withoutAccess = compileGraph(graph(relationshipNodes, namedEdges.filter((edge) => edge.relationship !== 'dynamo-read')));
assert.doesNotMatch(withoutAccess.terraformConfig, /ITEM_TABLE/);
assert.match(withoutAccess.terraformConfig, /"STAGE" = "test"/);
assert.match(withoutAccess.terraformConfig, /aws_lambda_event_source_mapping/);
const edgeCoverage = relationshipCoverage();
assert.equal(edgeCoverage.variants.length, 248);
assert.ok(edgeCoverage.pairs.length > 100);
assert.equal(relationshipOptions({ type: 'aws_vpc', mode: 'resource' }, { type: 'aws_subnet', mode: 'resource' })[0].id, 'reference:id:vpc_id');

const invalid = compileGraph(graph(direct.nodes, [...direct.edges, {
  source: 'support', target: 'subscription', bindings: [{ output: 'arn', input: 'topic_arn' }],
}]));
assert.match(invalid.errors[0].message, /two exportable nodes/);
assert.equal(invalid.terraformConfig, undefined);
const queued = { a: direct.nodes.queue, b: direct.nodes.queue };
const binding = { output: 'id', input: 'name' };
assert.match(compileGraph(graph(queued, [{ source: 'a', target: 'b', bindings: [binding] },
  { source: 'b', target: 'a', bindings: [binding] }])).errors[0].message, /cycle/);
assert.match(compileGraph(graph(queued, [{ source: 'a', target: 'missing' }])).errors[0].message, /missing node/);
assert.equal(compileGraph(graph(queued, [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }])).errors.length, 0);
assert.throws(() => parseGraph({ version: 2 }), /version/);
assert.match(compileGraph(graph({ unknown: { category: 'missing', service: 'S3' } })).errors[0].message, /Unknown AWS catalog/);
assert.match(compileGraph(graph(queued, [
  { source: 'a', target: 'b', bindings: [binding, binding] },
])).errors[0].message, /Multiple connections/);
assert.throws(() => parseGraph(graph({ a: { ...queued.a, settings: [] } })), /Invalid node/);
const escaped = compileGraph(graph({ a: node('Application-Integration', 'Simple-Queue-Service', { name: '${var.example} %{ if true }' }) }));
assert.match(escaped.terraformConfig, /\$\$\{var.example\} %%\{/);

const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { TerraformForm } = require('../src/components/Designer/Configuration/TerraformFields');
const { fieldHints } = require('../src/components/Designer/Configuration/fieldHints');
const form = (type, values = {}, optional = false) => renderToStaticMarkup(createElement(TerraformForm, {
  block: resources[type], values, optional, hints: fieldHints[type] ?? {}, update() {},
}));
const sqsForm = form('aws_sqs_queue', { delay_seconds: 50, tags: { Environment: 'demo' } });
assert.match(sqsForm, /type="range"[^>]*max="900"/);
assert.match(sqsForm, /type="checkbox"/);
assert.match(sqsForm, /Add entry/);
assert.match(sqsForm, /Advanced JSON/);
const dynamoForm = form('aws_dynamodb_table', {
  billing_mode: 'PAY_PER_REQUEST', attribute: [{ name: 'id', type: 'S' }],
});
assert.match(dynamoForm, /<option value="PAY_PER_REQUEST" selected="">On demand/);
assert.match(dynamoForm, /<option value="S" selected="">String/);
assert.doesNotMatch(dynamoForm, /Read capacity/);
assert.match(form('aws_dynamodb_table', { billing_mode: 'PROVISIONED' }), /Read capacity/);
const lambdaForm = form('aws_lambda_function', { package_type: 'Image' });
assert.match(lambdaForm, /Container image URI/);
assert.doesNotMatch(lambdaForm, /Local ZIP file/);
assert.match(form('aws_lambda_function', { layers: ['arn:aws:lambda:us-east-2:123456789012:layer:example:1'] }), /Add item/);

const browserValues = new Map();
let full = false;
const storage = {
  get length() { return browserValues.size; },
  key(index) { return Array.from(browserValues.keys())[index] ?? null; },
  getItem(key) { return browserValues.get(key) ?? null; },
  removeItem(key) { browserValues.delete(key); },
  setItem(key, value) {
    if (full) throw new Error('Quota exceeded');
    browserValues.set(key, value);
  },
};
const blank = createTemplate(storage, '  Blank  ');
assert.equal(blank.name, 'Blank');
assert.deepEqual(blank.draft.positions, {});
assert.equal(blank.versions.length, 0);
assert.throws(() => createTemplate(storage, ' '), /template name/);

const initial = starterDesign(AWS_TEMPLATES['S3+CloudFront']);
const graphOutput = (design) => compileGraph(exportGraph(design, 'us-east-2')).terraformConfig;
assert.ok(graphOutput(initial));
const template = createTemplate(storage, 'CDN site', initial);
assert.equal(graphOutput(readTemplate(storage, template.id).draft), graphOutput(initial));
assert.ok(Object.keys(initial.positions).length === 2);
const checkpoint = updateTemplate(storage, template, initial, { saveVersion: true });
const first = Object.keys(initial.graphNodes)[0];
let edit = graphReducer(undefined, loadDesign(initial));
edit = graphReducer(edit, setPositions({ [first]: { x: 42, y: 108 } }));
const originalEdge = Object.values(initial.graphEdges)[0];
edit = graphReducer(edit, addGraphEdge({ ...originalEdge, sourceHandle: 'top', targetHandle: 'bottom' }));
edit = graphReducer(edit, addGraphEdge({ ...originalEdge }));
const changed = captureDesign(edit);
const draft = updateTemplate(storage, checkpoint, changed);
assert.equal(draft.versions.length, 1);
assert.equal(Object.hasOwn(draft.versions[0], 'note'), false);
assert.deepEqual(readTemplate(storage, template.id).draft.positions[first], { x: 42, y: 108 });
assert.deepEqual(readTemplate(storage, template.id).versions[0].design, checkpoint.versions[0].design);
const savedEdge = Object.values(readTemplate(storage, template.id).draft.graphEdges)[0];
assert.deepEqual(savedEdge.bindings, originalEdge.bindings);
assert.equal(savedEdge.sourceHandle, 'top');
assert.equal(savedEdge.targetHandle, 'bottom');
assert.equal(graphOutput(readTemplate(storage, template.id).draft), graphOutput(initial));
assert.throws(() => updateTemplate(storage, checkpoint, initial), /another tab/);
full = true;
assert.throws(() => updateTemplate(storage, draft, changed, { saveVersion: true }), /Could not save locally/);
assert.equal(readTemplate(storage, template.id).versions.length, 1);
full = false;
const restored = updateTemplate(storage, draft, draft.versions[0].design);
const next = updateTemplate(storage, restored, restored.draft, { name: 'Renamed CDN', saveVersion: true });
assert.deepEqual(next.draft.positions, initial.positions);
assert.deepEqual(next.versions.map((version) => version.number), [1, 2]);
assert.equal(readTemplate(storage, template.id).name, 'Renamed CDN');
browserValues.set('stratus.template.invalid', 'malformed');
assert.equal(listTemplates(storage).unreadable, 1);
assert.equal(listTemplates(storage).templates.length, 2);
assert.throws(() => deleteTemplate(storage, template), /another tab/);
deleteTemplate(storage, next);
assert.throws(() => readTemplate(storage, template.id), /not found/);
assert.deepEqual(listTemplates(storage).templates.map(({ id }) => id), [blank.id]);

const catalog = coverage();
assert.equal(catalog.length, 313);
assert.ok(catalog.every((entry) => entry.types.length || entry.reason));
assert.ok(catalog.filter((entry) => entry.types.length).length > 140);
const types = new Set(catalog.flatMap((entry) => entry.types).filter((type) => !modules[type]));

function accountFields(schema, parent) {
  const attributes = Object.entries(schema.attributes).flatMap(([name, field]) => {
    const path = parent + '.' + name;
    const own = (!field.computed || field.optional || field.required) && /account|owner|principal|catalog_id|registry_id|catalog$|registry$/i.test(name)
      ? [path] : [];
    return field.nested ? own.concat(accountFields(field.nested, path)) : own;
  });
  return attributes.concat(Object.entries(schema.blocks).flatMap(([name, block]) => accountFields(block, parent + '.' + name)));
}

const scannedFields = Object.entries({ ...resources, ...Object.fromEntries(
  Object.entries(modules).map(([type, module]) => [type, module.schema]),
) }).flatMap(([type, schema]) => accountFields(schema, type)).sort();
const defaultedFields = Object.entries(accountRules).flatMap(([type, rules]) => rules.map(({ path }) => type + '.' + path));
assert.deepEqual(scannedFields, [...defaultedFields, ...Object.keys(accountExclusions)].sort());

const caller = new Expression('data.aws_caller_identity.stratus_current.account_id');
const account = () => caller;
for (const [type, rules] of Object.entries(accountRules)) {
  for (const rule of rules) {
    const fields = rule.path.split('.');
    const key = fields.pop();
    const siblings = type === 'aws_lambda_permission' ? { principal: 's3.amazonaws.com' }
      : type === 'aws_redshift_cluster' ? { snapshot_identifier: 'sample' } : {};
    const nest = (value) => fields.reduceRight((child, field) => ({ [field]: [child] }), value);
    const read = (value) => fields.reduce((parent, field) => parent[field][0], value)[key];
    assert.deepEqual(read(applyAccountDefaults(type, nest(siblings), account)), rule.collection ? [caller] : caller);
    const explicit = rule.collection ? ['123456789012'] : '123456789012';
    assert.deepEqual(read(applyAccountDefaults(type, nest({ ...siblings, [key]: explicit }), account)), explicit);
  }
}
assert.deepEqual(applyAccountDefaults('aws_cloudwatch_metric_alarm', { metric_query: [{ expression: 'm1 + m2' }] }, account),
  { metric_query: [{ expression: 'm1 + m2' }] });
assert.deepEqual(applyAccountDefaults('aws_redshift_cluster', { snapshot_arn: 'arn:example' }, account), { snapshot_arn: 'arn:example' });
assert.deepEqual(applyAccountDefaults('aws_glue_catalog_database', { name: 'example' }, account), { name: 'example', catalog_id: caller });
assert.deepEqual(applyAccountDefaults('aws_lambda_permission', { principal: 'events.amazonaws.com' }, account),
  { principal: 'events.amazonaws.com' });

const accountFixture = verify('account-defaults', graph({
  inspector: node('Security-Identity-Compliance', 'Inspector', { resource_types: ['EC2'] }),
  database: node('Analytics', 'Glue', { name: 'account_default_test', target_database: [{ database_name: 'existing' }] }),
  workgroup: node('Analytics', 'Athena', {
    name: 'account-default-test',
    configuration: [{ result_configuration: [{ output_location: 's3://example-results/results/' }] }],
  }),
})).terraformConfig;
assert.equal((accountFixture.match(/data "aws_caller_identity" "stratus_current"/g) ?? []).length, 1);
assert.match(accountFixture, /account_ids = \[data\.aws_caller_identity\.stratus_current\.account_id\]/);
assert.match(accountFixture, /expected_bucket_owner = data\.aws_caller_identity\.stratus_current\.account_id/);

// The provider schema omits some exactly-one-of and required nested block rules.
const fixtureFields = {
  aws_acm_certificate: ['domain_name'],
  aws_apprunner_service: ['source_configuration.image_repository'],
  aws_autoscaling_group: ['launch_template'],
  aws_batch_job_queue: ['compute_environment_order'],
  aws_cloudwatch_event_rule: ['schedule_expression'],
  aws_codeguruprofiler_profiling_group: ['agent_orchestration_config'],
  aws_connect_instance: ['instance_alias'],
  aws_ebs_volume: ['size'],
  aws_fsx_ontap_file_system: ['throughput_capacity'],
  aws_glue_crawler: ['s3_target'],
  aws_imagebuilder_image_pipeline: ['image_recipe_arn'],
  aws_instance: ['ami', 'instance_type'],
  aws_lambda_event_source_mapping: ['event_source_arn'],
  aws_lambda_function: ['image_uri'],
  aws_lb: ['subnets'],
  aws_quicksight_data_source: ['parameters.athena'],
  aws_resiliencehub_resiliency_policy: ['policy.az', 'policy.hardware', 'policy.software'],
  aws_route53_record: ['records', 'ttl'],
  aws_securitylake_data_lake: ['configuration'],
  aws_servicecatalog_product: ['provisioning_artifact_parameters.template_url'],
  aws_spot_instance_request: ['ami', 'instance_type'],
  aws_ssm_parameter: ['value'],
  aws_storagegateway_gateway: ['activation_key'],
  aws_transcribe_vocabulary: ['vocabulary_file_uri'],
  aws_verifiedpermissions_policy_store: ['validation_settings'],
};

function placeholder(schema, required = []) {
  const attrs = Object.entries(schema.attributes)
    .filter(([key, field]) => field.required || required.includes(key))
    .map(([key]) => [key, new Expression('var.unknown')]);
  const blocks = Object.entries(schema.blocks).flatMap(([key, field]) => {
    const nested = required.filter((path) => path.startsWith(key + '.')).map((path) => path.slice(key.length + 1));
    if (!field.min && !nested.length && !required.includes(key)) return [];
    const item = placeholder(field, nested);
    const value = field.mode === 'list' || field.mode === 'set' ? Array.from({ length: field.min || 1 }, () => item)
      : field.mode === 'map' ? { sample: item } : item;
    return [[key, value]];
  });
  return Object.fromEntries([...attrs, ...blocks]);
}

const structural = [];
for (const type of types) {
  const schema = resources[type];
  structural.push('resource "' + type + '" "sample" {\n' + body(schema, placeholder(schema, fixtureFields[type]), type) + '\n}');
}
let referenceCount = 0;
for (const pair of edgeCoverage.pairs) {
  if (!resources[pair.source] || !resources[pair.target]) continue;
  const options = relationshipOptions({ type: pair.source, mode: 'resource' }, { type: pair.target, mode: 'resource' });
  for (const { effect, input, output } of options) {
    if (effect !== 'reference' && effect !== 'list-reference') continue;
    const schema = resources[pair.target];
    const values = placeholder(schema, fixtureFields[pair.target]);
    if (pair.target === 'aws_lambda_function' && input === 's3_bucket') {
      delete values.image_uri;
      values.s3_key = new Expression('var.unknown');
    }
    const binding = new Expression(pair.source + '.sample.' + output);
    values[input] = effect === 'list-reference' ? [binding] : binding;
    structural.push('resource "' + pair.target + '" "edge_sample_' + referenceCount + '" {\n' + body(schema, values, pair.target) + '\n}');
    referenceCount++;
  }
}
assert.ok(referenceCount > 100);
if (exportDir) {
  const directory = path.join(exportDir, 'catalog');
  fs.mkdirSync(directory, { recursive: true });
  const header = standard.terraformConfig.split(/\nresource /)[0];
  fs.writeFileSync(path.join(exportDir, 'relationship-coverage.json'), JSON.stringify(edgeCoverage, null, 2) + '\n');
  fs.writeFileSync(path.join(exportDir, 'catalog-coverage.json'), JSON.stringify(catalog, null, 2) + '\n');
  fs.writeFileSync(path.join(directory, 'main.tf'), header + '\nvariable "unknown" { type = any }\n\n' + structural.join('\n\n') + '\n');
}
console.log('Relationship audit: ' + edgeCoverage.pairs.length + ' named pairs across ' +
  edgeCoverage.variants.filter((variant) => variant.incoming || variant.outgoing).length + ' of ' + edgeCoverage.variants.length + ' variants. ' + referenceCount + ' resource reference fixtures.');
console.log(`Compiler checks passed. ${catalog.filter((entry) => entry.types.length).length}/${catalog.length} entries mapped to ${types.size} AWS resource types.`);

