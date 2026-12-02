import { AWS_PROVIDER_VERSION, catalogHas, modules, omissionReason, resources, variants, variantSchema, writable } from './catalog';
import { defaultBindings, LAMBDA_DEFAULTS } from './graph';
import type { ExportGraph, ExportNode } from './graph';
import { relationshipOptions } from './relationships';
import { applyRelationshipEffects } from './relationship-effects';
import { applyAccountDefaults } from './account-defaults';
import type { SelectedRelationship } from './relationship-effects';
import { body, Expression, expression, literal, own, record } from './hcl';

interface Diagnostic {
  message: string;
  nodeId?: string;
  edge?: string;
}

interface Node {
  id: string;
  type: string;
  name: string;
  mode: string;
  values: Record<string, unknown>;
  data: ExportNode;
}

const S3 = 'aws_s3_bucket';
const CDN = 'aws_cloudfront_distribution';
const DNS = 'aws_route53_zone';
const ACM_REGION = 'us-east-1';

function address(node: Node) {
  return (modules[node.type] ? 'module' : node.type) + '.' + node.name;
}

function ref(node: Node, field: string) {
  return new Expression(address(node) + '.' + field);
}

function stableName(id: string) {
  // Encode punctuation as well as underscores so distinct IDs cannot collide.
  return 'node_' + Array.from(id, (char) => /^[a-zA-Z0-9]$/.test(char) ? char : '_' + char.codePointAt(0)!.toString(16) + '_').join('');
}

export function parseGraph(input: unknown): ExportGraph {
  if (!record(input)) throw new Error('Expected an export graph');
  if (input.version === undefined && record(input.graphServices) && record(input.graphEdges)) {
    const nodes = Object.fromEntries(Object.entries(input.graphServices).map(([id, schema]) => {
      if (!record(schema)) throw new Error('Invalid legacy node ' + id);
      const mode = schema.id === 'Simple-Storage-Service' ? 'website'
        : schema.id === 'CloudFront' ? 'cdn'
        : schema.id === 'Route-53' ? 'alias' : undefined;
      const legacyDeploy = record(schema.deploy) ? { ...schema.deploy } : schema.deploy;
      if (record(legacyDeploy) && record(legacyDeploy.build_directory) && typeof legacyDeploy.build_directory.value === 'string') {
        legacyDeploy.build_directory = { ...legacyDeploy.build_directory, value: legacyDeploy.build_directory.value.replace(/^\/+/, '') };
      }
      return [id, { category: schema.category, service: schema.id, settings: { mode }, preserveLegacyAddresses: true, legacyConfig: schema.config, legacyDeploy }];
    }));
    return parseGraph({ version: 1, region: 'us-east-2', nodes, edges: Object.values(input.graphEdges) });
  }
  if (input.version !== 1 || typeof input.region !== 'string' || !/^[a-z]{2}(?:-[a-z]+)+-\d+$/.test(input.region)
      || !record(input.nodes) || !Array.isArray(input.edges)) {
    throw new Error('Expected graph version 1, an AWS region, nodes, and edges');
  }
  for (const [id, node] of Object.entries(input.nodes)) {
    if (!id || id.length > 128 || !record(node) || typeof node.category !== 'string' || typeof node.service !== 'string'
      || (node.settings !== undefined && (!record(node.settings)
        || (node.settings.type !== undefined && typeof node.settings.type !== 'string')
        || (node.settings.mode !== undefined && (typeof node.settings.mode !== 'string' || !['resource', 'website', 'cdn', 'alias'].includes(node.settings.mode)))
        || (node.settings.values !== undefined && !record(node.settings.values))))
      || (node.preserveLegacyAddresses !== undefined && typeof node.preserveLegacyAddresses !== 'boolean')
      || (node.legacyConfig !== undefined && !record(node.legacyConfig))
      || (node.legacyDeploy !== undefined && !record(node.legacyDeploy))) throw new Error('Invalid node ' + id);
  }
  for (const edge of input.edges) {
    if (!record(edge) || typeof edge.source !== 'string' || typeof edge.target !== 'string'
      || (edge.relationship !== undefined && typeof edge.relationship !== 'string')
      || (edge.settings !== undefined && !record(edge.settings))
      || (edge.bindings !== undefined && (!Array.isArray(edge.bindings)
        || edge.bindings.some((binding) => !record(binding) || typeof binding.input !== 'string' || typeof binding.output !== 'string')))) {
      throw new Error('Invalid edge');
    }
  }
  return input as unknown as ExportGraph;
}

export function compileGraph(graph: ExportGraph) {
  const errors: Diagnostic[] = [];
  const omitted: Diagnostic[] = [];
  const nodes = new Map<string, Node>();
  const labels = new Map<string, string>();
  for (const id of Object.keys(graph.nodes).sort()) {
    const data = graph.nodes[id];
    if (!catalogHas(data.category, data.service)) {
      errors.push({ nodeId: id, message: 'Unknown AWS catalog entry ' + data.category + '/' + data.service });
      continue;
    }
    const types = variants(data.category, data.service);
    const type = data.settings?.type ?? types[0];
    if (!type && !types.length) {
      omitted.push({ nodeId: id, message: data.service + ': ' + omissionReason(data.service) });
      continue;
    }
    if (!types.includes(type)) {
      errors.push({ nodeId: id, message: 'Unsupported Terraform variant ' + type });
      continue;
    }
    const mode = data.settings?.mode ?? 'resource';
    if (mode !== 'resource' && !((mode === 'website' && type === S3) || (mode === 'cdn' && type === CDN) || (mode === 'alias' && type === DNS))) {
      errors.push({ nodeId: id, message: 'Unsupported Terraform mode ' + mode });
      continue;
    }
    const legacyName = !data.preserveLegacyAddresses ? undefined : mode === 'website' ? data.legacyConfig?.bucket_name?.value
      : mode === 'cdn' ? data.legacyConfig?.name?.value
      : mode === 'alias' && typeof data.legacyConfig?.domain?.value === 'string' ? data.legacyConfig.domain.value.replace(/\./g, '-') : undefined;
    const name = typeof legacyName === 'string' && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(legacyName) ? legacyName : stableName(id);
    const values = { ...data.settings?.values };
    if (mode === 'resource') {
      if (data.service === 'public subnet') values.map_public_ip_on_launch ??= true;
      if (data.service === 'private subnet') values.map_public_ip_on_launch ??= false;
      if (data.service === 'Express-Workflows') values.type ??= 'EXPRESS';
    }
    const node = { id, type, name, mode, values, data };
    if (labels.has(address(node))) {
      errors.push({ nodeId: id, message: 'Duplicate Terraform address ' + address(node) });
    }
    labels.set(address(node), id);
    nodes.set(id, node);
  }

  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  const bindings = new Map<string, Map<string, { node: Node; output: string }>>();
  const selections: SelectedRelationship<Node>[] = [];
  const collections = new Map<string, Map<string, Map<string, Expression>>>();
  const explicit = new Map<string, Set<string>>();
  function dependency(prerequisite: Node, dependent: Node) {
    if (!incoming.has(dependent.id)) incoming.set(dependent.id, new Set());
    if (!outgoing.has(prerequisite.id)) outgoing.set(prerequisite.id, new Set());
    incoming.get(dependent.id)!.add(prerequisite.id);
    outgoing.get(prerequisite.id)!.add(dependent.id);
  }
  const edges = [...graph.edges].sort((a, b) =>
    JSON.stringify([a.source, a.target, a.relationship, a.settings, a.bindings]).localeCompare(
      JSON.stringify([b.source, b.target, b.relationship, b.settings, b.bindings]), 'en'));
  for (const edge of edges) {
    const label = edge.source + ' → ' + edge.target;
    const source = nodes.get(edge.source);
    const target = nodes.get(edge.target);
    if (!own(graph.nodes, edge.source) || !own(graph.nodes, edge.target)) {
      errors.push({ edge: label, message: 'Connection references a missing node' });
      continue;
    }
    if (edge.relationship === 'visual') continue;
    let ports = edge.bindings ?? (source && target ? inferBindings(source, target) : []);
    if (edge.relationship) {
      const option = source && target && relationshipOptions(source, target).find(({ id }) => id === edge.relationship);
      if (!source || !target || !option) {
        errors.push({ edge: label, message: 'Relationship is incompatible with the selected Terraform variants' });
        continue;
      }
      if (edge.settings && Object.keys(edge.settings).some((key) => !option.settings?.some((field) => field.key === key))) {
        errors.push({ edge: label, message: 'Relationship contains an unsupported setting' });
        continue;
      }
      if (option.effect === 'depends') {
        const dependencies = explicit.get(target.id) ?? new Set();
        dependencies.add(address(source));
        explicit.set(target.id, dependencies);
        dependency(source, target);
        continue;
      }
      if (option.effect !== 'reference' && option.effect !== 'list-reference') {
        if (option.effect === 'dynamo') dependency(target, source);
        selections.push({ edge, option, source, target, label });
        continue;
      }
      if (own(target.values, option.input!)) {
        errors.push({ edge: label, message: 'Destination already configures ' + option.input! + '. Clear that setting to use this relationship.' });
        continue;
      }
      if (option.effect === 'list-reference') {
        const fields = collections.get(target.id) ?? new Map<string, Map<string, Expression>>();
        const sources = fields.get(option.input!) ?? new Map<string, Expression>();
        sources.set(source.id, ref(source, option.output!));
        fields.set(option.input!, sources);
        collections.set(target.id, fields);
        dependency(source, target);
        continue;
      }
      ports = [{ output: option.output!, input: option.input! }];
    }
    if (!ports.length) continue;
    if (!source || !target) {
      errors.push({ edge: label, message: 'Provisioning connections require two exportable nodes' });
      continue;
    }
    const inputs = bindings.get(target.id) ?? new Map();
    bindings.set(target.id, inputs);
    for (const port of ports) {
      const attributes = variantSchema(source.type).attributes;
      const attr = own(attributes, port.output) ? attributes[port.output] : undefined;
      const expected = inputType(target, port.input);
      const outputType = attr?.type;
      if (!expected || !outputType || JSON.stringify(expected) !== JSON.stringify(outputType) || attr?.sensitive) {
        errors.push({ edge: label, message: 'Incompatible connection ' + port.output + ' → ' + port.input });
        continue;
      }
      if (inputs.has(port.input)) {
        errors.push({ edge: label, message: 'Multiple connections bind ' + port.input });
        continue;
      }
      inputs.set(port.input, { node: source, output: port.output });
      dependency(source, target);
    }
  }
  const queue = Array.from(nodes.keys()).filter((id) => !incoming.get(id)?.size);
  for (let index = 0; index < queue.length; index++) {
    for (const target of Array.from(outgoing.get(queue[index]) ?? [])) {
      const sources = incoming.get(target)!;
      sources.delete(queue[index]);
      if (!sources.size) queue.push(target);
    }
  }
  if (queue.length !== nodes.size) {
    const ordered = new Set(queue);
    for (const id of Array.from(nodes.keys())) if (!ordered.has(id)) errors.push({ nodeId: id, message: 'Provisioning dependency cycle or downstream of a cycle' });
  }

  const output = new Map<string, string>();
  const certificates = new Map<string, { zone: Node; domain: string }>();
  const origins = new Map<string, Node>();
  for (const node of Array.from(nodes.values())) {
    if (node.mode === 'alias') {
      const distribution = bindings.get(node.id)?.get('alias_name')?.node;
      const domain = node.values.name ?? node.data.legacyConfig?.domain?.value;
      if (distribution?.mode === 'cdn' && typeof domain === 'string' && domain) {
        if (certificates.has(distribution.id)) errors.push({ nodeId: node.id, message: 'A CDN preset supports one custom DNS zone' });
        certificates.set(distribution.id, { zone: node, domain });
      }
    }
    const origin = bindings.get(node.id)?.get('origin_domain_name')?.node;
    if (node.mode === 'cdn' && origin?.type === S3) {
      if (origins.has(origin.id)) errors.push({ nodeId: node.id, message: 'A bucket can serve one CDN preset' });
      origins.set(origin.id, node);
    }
  }
  function emit(type: string, name: string, values: Record<string, unknown>, meta: Record<string, Expression> = {}) {
    const key = type + '.' + name;
    if (output.has(key)) throw new Error('Duplicate Terraform resource ' + key);
    const fields = body(resources[type], applyAccountDefaults(type, values, deploymentAccount), type);
    const extra = Object.keys(meta).sort().map((field) => '  ' + field + ' = ' + expression(meta[field]));
    output.set(key, 'resource ' + literal(type) + ' ' + literal(name) + ' {\n' + [...extra, fields].filter(Boolean).join('\n') + '\n}');
  }
  const effective = new Map<string, Record<string, unknown>>();
  nodes.forEach((node) => {
    const values = { ...node.values };
    if (node.mode === 'resource') {
      bindings.get(node.id)?.forEach((binding, input) => { values[input] = ref(binding.node, binding.output); });
      collections.get(node.id)?.forEach((sources, input) => {
        if (own(values, input)) errors.push({ nodeId: node.id, message: 'Multiple connections bind ' + input });
        values[input] = Array.from(sources.keys()).sort().map((id) => sources.get(id));
      });
      if (node.type === 'aws_lambda_function') {
        values.memory_size ??= LAMBDA_DEFAULTS.memory_size;
        values.timeout ??= LAMBDA_DEFAULTS.timeout;
        if (values.role === undefined || values.role === null || values.role === '') {
          const roleName = node.name + '_execution';
          emit('aws_iam_role', roleName, {
            name_prefix: 'stratus-lambda-',
            assume_role_policy: JSON.stringify({
              Version: '2012-10-17',
              Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }],
            }),
          });
          values.role = new Expression('aws_iam_role.' + roleName + '.arn');
        }
      }
    }
    effective.set(node.id, values);
  });
  function deploymentAccount() {
    const address = 'data.aws_caller_identity.stratus_current';
    output.set(address, 'data "aws_caller_identity" "stratus_current" {}');
    return new Expression(address + '.account_id');
  }
  applyRelationshipEffects(selections, effective, ref, emit, (edge, message) => errors.push({ edge, message }));
  for (const node of Array.from(nodes.values())) {
    try {
      const ports = bindings.get(node.id);
      const values = effective.get(node.id)!;
      if (node.mode === 'resource') {
        if (node.type === 'aws_lambda_function' && values.package_type === 'Image'
            && !(values.image_uri instanceof Expression) && (typeof values.image_uri !== 'string' || !values.image_uri.trim())) {
          throw new Error('Enter a container image URI for this Lambda function.');
        }
        const module = modules[node.type];
        if (module) {
          const fields = body(module.schema, values, node.type);
          const lines = [
            'module ' + literal(node.name) + ' {',
            '  source = ' + literal(module.source),
            '  version = ' + literal(module.version),
            fields,
            '}',
          ];
          output.set(address(node), lines.filter(Boolean).join('\n'));
        } else {
          const dependencies = explicit.get(node.id);
          const meta: Record<string, Expression> = dependencies
            ? { depends_on: new Expression('[' + Array.from(dependencies).sort().join(', ') + ']') }
            : {};
          emit(node.type, node.name, values, meta);
        }
        continue;
      }
      if (node.mode === 'website') {
        const name = node.data.legacyConfig?.bucket_name?.value;
        if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,36}$/.test(name)) throw new Error('Bucket prefix must contain 1–37 lowercase letters, digits, or hyphens');
        emit(S3, node.name, { bucket_prefix: name + '-' });
        const bucket = ref(node, 'id');
        const arn = ref(node, 'arn');
        const distribution = origins.get(node.id);
        const block = 'aws_s3_bucket_public_access_block.' + node.name;
        emit('aws_s3_bucket_public_access_block', node.name, {
          bucket, block_public_acls: true, ignore_public_acls: true,
          block_public_policy: !!distribution, restrict_public_buckets: !!distribution,
        });
        const statement = distribution
          ? { Principal: { Service: 'cloudfront.amazonaws.com' }, Condition: { StringEquals: { 'AWS:SourceArn': ref(distribution, 'arn') } } }
          : { Principal: '*' };
        emit('aws_s3_bucket_policy', node.name, {
          bucket, policy: new Expression('jsonencode(' + expression({ Version: '2012-10-17', Statement: [{
            Effect: 'Allow', Action: 's3:GetObject', Resource: new Expression('format("%s/*", ' + arn.code + ')'), ...statement,
          }] }) + ')'),
        }, { depends_on: new Expression('[' + block + ']') });
        if (!distribution) emit('aws_s3_bucket_website_configuration', node.name, { bucket, index_document: [{ suffix: 'index.html' }] });
        if (node.data.legacyConfig?.versioning?.value === true) {
          emit('aws_s3_bucket_versioning', node.name, { bucket, versioning_configuration: [{ status: 'Enabled' }] });
        }
        const directory = node.data.legacyDeploy?.build_directory?.value;
        if (typeof directory === 'string' && directory) {
          if (!/^[a-zA-Z0-9_. /-]+$/.test(directory) || directory.startsWith('/') || directory.split('/').includes('..')) {
            throw new Error('Build directory must be a relative path inside the Terraform project');
          }
          emit('aws_s3_object', node.name, {
            bucket, key: new Expression('each.value'),
            source: new Expression('format("%s/%s", ' + literal(directory) + ', each.value)'),
            content_type: new Expression('lookup({ html = "text/html", css = "text/css", js = "text/javascript", json = "application/json", svg = "image/svg+xml", png = "image/png", jpg = "image/jpeg", jpeg = "image/jpeg", webp = "image/webp", ico = "image/x-icon", woff2 = "font/woff2" }, lower(element(reverse(split(".", each.value)), 0)), "application/octet-stream")'),
            source_hash: new Expression('filemd5(format("%s/%s", ' + literal(directory) + ', each.value))'),
          }, { for_each: new Expression('fileset(' + literal(directory) + ', "**")') });
        }
      }
      if (node.mode === 'cdn') {
        const origin = ports?.get('origin_domain_name');
        if (!origin || origin.node.mode !== 'website' || origin.output !== 'bucket_regional_domain_name') throw new Error('Connect an S3 website preset as the CDN origin');
        const certificate = certificates.get(node.id);
        const access = 'aws_cloudfront_origin_access_control.' + node.name;
        emit('aws_cloudfront_origin_access_control', node.name, {
          name: node.name, origin_access_control_origin_type: 's3', signing_behavior: 'always', signing_protocol: 'sigv4',
        });
        let viewer = { cloudfront_default_certificate: true } as Record<string, unknown>;
        if (certificate) {
          emit('aws_acm_certificate', node.name, {
            domain_name: certificate.domain, validation_method: 'DNS',
          }, { provider: new Expression('aws.acm') });
          const option = 'one(aws_acm_certificate.' + node.name + '.domain_validation_options)';
          const recordName = node.name + '_validation';
          emit('aws_route53_record', recordName, {
            zone_id: ref(certificate.zone, 'zone_id'), name: new Expression(option + '.resource_record_name'),
            type: new Expression(option + '.resource_record_type'), records: [new Expression(option + '.resource_record_value')], ttl: 60,
          });
          emit('aws_acm_certificate_validation', node.name, {
            certificate_arn: new Expression('aws_acm_certificate.' + node.name + '.arn'),
            validation_record_fqdns: [new Expression('aws_route53_record.' + recordName + '.fqdn')],
          }, { provider: new Expression('aws.acm') });
          viewer = {
            acm_certificate_arn: new Expression('aws_acm_certificate_validation.' + node.name + '.certificate_arn'),
            ssl_support_method: 'sni-only', minimum_protocol_version: 'TLSv1.2_2021',
          };
        }
        const comment = node.data.legacyConfig?.name?.value;
        emit(CDN, node.name, {
          ...(typeof comment === 'string' && comment ? { comment } : {}),
          ...(certificate ? { aliases: [certificate.domain] } : {}),
          enabled: true, default_root_object: 'index.html', is_ipv6_enabled: true,
          origin: [{ domain_name: ref(origin.node, origin.output), origin_id: 's3', origin_access_control_id: new Expression(access + '.id') }],
          viewer_certificate: [viewer],
          restrictions: [{ geo_restriction: [{ restriction_type: 'none' }] }],
          default_cache_behavior: [{
            cache_policy_id: '658327ea-f89d-4fab-a63d-7e88639e58f6',
            viewer_protocol_policy: 'redirect-to-https', compress: true,
            allowed_methods: ['GET', 'HEAD'], cached_methods: ['GET', 'HEAD'], target_origin_id: 's3',
          }],
        });
      }
      if (node.mode === 'alias') {
        const domain = values.name ?? node.data.legacyConfig?.domain?.value;
        if (typeof domain !== 'string' || !domain) throw new Error('DNS domain is required');
        emit(DNS, node.name, { name: domain });
        const aliasName = ports?.get('alias_name');
        const aliasZone = ports?.get('alias_zone_id');
        if (!aliasName || !aliasZone || aliasName.node !== aliasZone.node || aliasName.node.mode !== 'cdn'
            || aliasName.output !== 'domain_name' || aliasZone.output !== 'hosted_zone_id') {
          throw new Error('Connect a CDN preset to configure the DNS alias');
        }
        emit('aws_route53_record', node.data.preserveLegacyAddresses ? 'root_domain' : node.name + '_alias', {
          zone_id: ref(node, 'zone_id'), name: domain, type: 'A',
          alias: [{ name: ref(aliasName.node, aliasName.output), zone_id: ref(aliasZone.node, aliasZone.output), evaluate_target_health: false }],
        });
      }
    } catch (error) {
      errors.push({ nodeId: node.id, message: error instanceof Error ? error.message : 'Terraform generation failed' });
    }
  }
  if (!nodes.size) errors.push({ message: 'Add at least one exportable AWS resource' });
  if (errors.length) return { errors, omitted };
  const header = [
    'terraform {',
    '  required_providers {',
    '    aws = {',
    '      source  = "hashicorp/aws"',
    '      version = "' + AWS_PROVIDER_VERSION + '"',
    '    }',
    '  }',
    '}',
    '',
    'provider "aws" {',
    '  region = ' + literal(graph.region),
    '}',
  ].join('\n');
  const provider = certificates.size ? '\n\nprovider "aws" {\n  alias  = "acm"\n  region = ' + literal(ACM_REGION) + '\n}' : '';
  const included = Array.from(nodes.values(), (node) => ({ nodeId: node.id, message: address(node) }));
  return { included, terraformConfig: header + provider + '\n\n' + Array.from(output.keys()).sort().map((key) => output.get(key)).join('\n\n') + '\n', errors, omitted };
}

function inferBindings(source: Node, target: Node) {
  return (target.mode === 'cdn' || target.mode === 'alias') ? defaultBindings(source.type, target.type) : [];
}

function inputType(node: Node, key: string) {
  if (node.mode === 'cdn') return key === 'origin_domain_name' ? 'string' : undefined;
  if (node.mode === 'alias') return key === 'alias_name' || key === 'alias_zone_id' ? 'string' : undefined;
  if (node.mode === 'website') return undefined;
  const attributes = variantSchema(node.type).attributes;
  return own(attributes, key) && writable(attributes[key]) ? attributes[key].type : undefined;
}

