import { createHash } from 'node:crypto';
import { Expression, expression, own, record } from './hcl';
import type { GraphEdge } from './graph';
import type { RelationshipOption } from './relationships';

interface Resource {
  type: string;
  id: string;
  values: Record<string, unknown>;
}

type Emit = (type: string, name: string, values: Record<string, unknown>, meta?: Record<string, Expression>) => void;

export interface SelectedRelationship<T extends Resource> {
  edge: GraphEdge;
  option: RelationshipOption;
  source: T;
  target: T;
  label: string;
}

const nameOf = (...parts: string[]) =>
  'edge_' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
const jsonPolicy = (statements: unknown[]) => new Expression('jsonencode(' + expression({
  Version: '2012-10-17', Statement: statements,
}) + ')');

export function applyRelationshipEffects<T extends Resource>(
  selections: SelectedRelationship<T>[],
  effective: Map<string, Record<string, unknown>>,
  ref: (node: T, field: string) => Expression,
  emit: Emit,
  report: (edge: string, message: string) => void,
) {
  const queuePolicies = new Map<T, { statements: unknown[]; label: string }>();
  const routes = new Map<T, Set<string>>();
  const bucketNotifications = new Set<string>();
  function grantRole(name: string, lambda: T, actions: string[], resource: Expression) {
    const role = effective.get(lambda.id)?.role;
    if (!(role instanceof Expression) && (typeof role !== 'string' || !/^arn:[a-z0-9-]+:iam::\d{12}:role\/(?:[\w+=,.@-]+\/)*[\w+=,.@-]+$/.test(role))) {
      throw new Error('Configure the Lambda execution role ARN or bind an IAM role first.');
    }
    emit('aws_iam_role_policy', name, {
      name, role: new Expression('element(reverse(split("/", ' + expression(role) + ')), 0)'),
      policy: jsonPolicy([{ Effect: 'Allow', Action: actions, Resource: resource }]),
    });
  }
  for (const { edge, option, source, target, label } of selections) {
    const name = nameOf(source.id, target.id, option.effect);
    try {
      switch (option.effect) {
        case 'dynamo': {
          const lambda = effective.get(source.id)!;
          const key = edge.settings?.environmentKey ?? 'DYNAMODB_TABLE_NAME';
          if (typeof key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]+$/.test(key)
              || /^(AWS_|LAMBDA_)/.test(key) || key === 'TZ') {
            throw new Error('Use an application environment variable name with at least two letters, digits, or underscores, beginning with a letter.');
          }
          const environment = lambda.environment ?? [];
          if (!Array.isArray(environment) || environment.length > 1 ||
              (environment.length === 1 && !record(environment[0]))) {
            throw new Error('Lambda environment must be a single environment block.');
          }
          const variables = environment[0]?.variables ?? {};
          if (!record(variables) || own(variables, key)) throw new Error('Lambda environment already defines ' + key + '. Choose a different key.');
          grantRole(name, source, option.actions!, ref(target, 'arn'));
          lambda.environment = [{ ...environment[0], variables: { ...variables, [key]: ref(target, 'name') } }];
          break;
        }
        case 'sqs-trigger':
        case 'dynamo-trigger':
        case 'kinesis-trigger': {
          const stream = option.effect === 'dynamo-trigger';
          const values = effective.get(source.id)!;
          if (stream && (values.stream_enabled !== true || typeof values.stream_view_type !== 'string')) {
            throw new Error('Enable DynamoDB Streams and configure its stream view type.');
          }
          const eventSource = ref(source, stream ? 'stream_arn' : 'arn');
          grantRole(name, target, option.actions!, eventSource);
          emit('aws_lambda_event_source_mapping', name, {
            event_source_arn: eventSource, function_name: ref(target, 'arn'),
            ...(option.effect !== 'sqs-trigger' ? { starting_position: 'LATEST' } : {}),
          }, { depends_on: new Expression('[aws_iam_role_policy.' + name + ']') });
          break;
        }
        case 's3-lambda':
        case 'sns-lambda': {
          const bucket = option.effect === 's3-lambda';
          const rawAccount = edge.settings?.accountId;
          const account = typeof rawAccount === 'string' ? rawAccount.trim() : rawAccount;
          const prefix = edge.settings?.prefix;
          if (bucket && account !== undefined && account !== '' && (typeof account !== 'string' || !/^\d{12}$/.test(account))) {
            throw new Error('Enter a 12-digit bucket owner account ID or leave it blank to use the deployment account.');
          }
          if (bucket && (bucketNotifications.has(source.id) || (prefix !== undefined &&
              (typeof prefix !== 'string' || prefix.includes('*'))))) {
            throw new Error('Configure one notification per bucket and use a literal object key prefix.');
          }
          if (!bucket && effective.get(source.id)?.fifo_topic === true) {
            throw new Error('SNS FIFO topics require an SQS subscription for Lambda processing.');
          }
          emit('aws_lambda_permission', name, {
            statement_id: name, action: 'lambda:InvokeFunction', function_name: ref(target, 'arn'),
            principal: bucket ? 's3.amazonaws.com' : 'sns.amazonaws.com', source_arn: ref(source, 'arn'),
            ...(bucket && account ? { source_account: account } : {}),
          });
          const meta = { depends_on: new Expression('[aws_lambda_permission.' + name + ']') };
          if (bucket) {
            emit('aws_s3_bucket_notification', name, {
              bucket: ref(source, 'id'), lambda_function: [{
                lambda_function_arn: ref(target, 'arn'), events: ['s3:ObjectCreated:*'],
                ...(prefix === undefined ? {} : { filter_prefix: prefix }),
              }],
            }, meta);
            bucketNotifications.add(source.id);
          } else {
            emit('aws_sns_topic_subscription', name, {
              topic_arn: ref(source, 'arn'), protocol: 'lambda', endpoint: ref(target, 'arn'),
            }, meta);
          }
          break;
        }
        case 'event-lambda': {
          emit('aws_lambda_permission', name, {
            statement_id: name, action: 'lambda:InvokeFunction', function_name: ref(target, 'arn'),
            principal: 'events.amazonaws.com', source_arn: ref(source, 'arn'),
          });
          const bus = effective.get(source.id)?.event_bus_name;
          emit('aws_cloudwatch_event_target', name, {
            rule: ref(source, 'name'), arn: ref(target, 'arn'), target_id: name,
            ...(bus === undefined ? {} : { event_bus_name: bus }),
          }, { depends_on: new Expression('[aws_lambda_permission.' + name + ']') });
          break;
        }
        case 'http-lambda': {
          const api = effective.get(source.id)!;
          if (api.protocol_type !== 'HTTP' || api.body !== undefined || api.target !== undefined) {
            throw new Error('Select HTTP protocol and create the API without an OpenAPI body or a quick-create target.');
          }
          const route = edge.settings?.routeKey ?? '$default';
          if (typeof route !== 'string' || (route !== '$default' && !/^(ANY|GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) \/[^\s?#]*$/.test(route))) {
            throw new Error('Enter $default or an HTTP method and path, such as GET /items.');
          }
          const keys = routes.get(source) ?? new Set<string>();
          if (keys.has(route)) throw new Error('The API already has a relationship for route ' + route + '.');
          keys.add(route);
          routes.set(source, keys);
          emit('aws_lambda_permission', name, {
            statement_id: name, action: 'lambda:InvokeFunction', function_name: ref(target, 'arn'),
            principal: 'apigateway.amazonaws.com',
            source_arn: new Expression('format("%s/*", ' + ref(source, 'execution_arn').code + ')'),
          });
          emit('aws_apigatewayv2_integration', name, {
            api_id: ref(source, 'id'), integration_type: 'AWS_PROXY', integration_uri: ref(target, 'invoke_arn'),
            integration_method: 'POST', payload_format_version: '2.0',
          });
          emit('aws_apigatewayv2_route', name, {
            api_id: ref(source, 'id'), route_key: route, authorization_type: 'AWS_IAM',
            target: new Expression('format("integrations/%s", aws_apigatewayv2_integration.' + name + '.id)'),
          }, { depends_on: new Expression('[aws_lambda_permission.' + name + ']') });
          break;
        }
        case 'event-sqs':
        case 'sns-sqs': {
          if (effective.get(target.id)?.policy !== undefined) {
            throw new Error('This queue has a manually configured policy. Use a manual subscription or remove that policy.');
          }
          const queuePolicy = nameOf(target.id, 'queue-policy');
          const meta = { depends_on: new Expression('[aws_sqs_queue_policy.' + queuePolicy + ']') };
          const event = option.effect === 'event-sqs';
          const queue = effective.get(target.id)!;
          if (event) {
            const bus = effective.get(source.id)?.event_bus_name;
            const messageGroup = edge.settings?.messageGroup;
            if ((queue.fifo_queue === true && !messageGroup) ||
                (messageGroup !== undefined && (typeof messageGroup !== 'string' || !messageGroup.trim() || messageGroup.length > 100))) {
              throw new Error('For FIFO delivery, enter a message group with up to 100 characters.');
            }
            emit('aws_cloudwatch_event_target', name, {
              rule: ref(source, 'name'), arn: ref(target, 'arn'), target_id: name,
              ...(bus === undefined ? {} : { event_bus_name: bus }),
              ...(messageGroup === undefined ? {} : { sqs_target: [{ message_group_id: messageGroup }] }),
            }, meta);
          } else {
            emit('aws_sns_topic_subscription', name, {
              topic_arn: ref(source, 'arn'), protocol: 'sqs', endpoint: ref(target, 'arn'),
            }, meta);
          }
          const group = queuePolicies.get(target) ?? { statements: [], label };
          group.statements.push({
            Effect: 'Allow', Action: 'sqs:SendMessage', Principal: { Service: event ? 'events.amazonaws.com' : 'sns.amazonaws.com' },
            Resource: ref(target, 'arn'), Condition: { ArnEquals: { 'aws:SourceArn': ref(source, 'arn') } },
          });
          queuePolicies.set(target, group);
          break;
        }
      }
    } catch (error) {
      report(label, error instanceof Error ? error.message : 'Relationship generation failed');
    }
  }
  routes.forEach((keys, api) => {
    emit('aws_apigatewayv2_stage', nameOf(api.id, 'http-stage'), { api_id: ref(api, 'id'), name: '$default', auto_deploy: true });
  });
  queuePolicies.forEach(({ statements, label }, queue) => {
    try {
      emit('aws_sqs_queue_policy', nameOf(queue.id, 'queue-policy'), {
        queue_url: ref(queue, 'url'), policy: jsonPolicy(statements),
      });
    } catch (error) {
      report(label, error instanceof Error ? error.message : 'Queue policy generation failed');
    }
  });
}

