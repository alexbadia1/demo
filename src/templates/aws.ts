import { v4 } from 'uuid';
import { IAddGraphNode } from '@/redux/designer/payload';
import { IGraphEdge } from '@/redux/designer/models';

export interface ITemplate {
  name: string;
  description: string;
  pros: string[];
  cons: string[];
  graphBuilder: () => IGraphBuilder;
}

export interface IGraphBuilder {
  graphNodes: Array<IAddGraphNode>;
  graphEdges: Array<IGraphEdge>;
}

const lambdaStarterImage = '123456789012.dkr.ecr.us-east-2.amazonaws.com/helloworld:v1';

function lambdaWithRole(name: string) {
  const lambda: IAddGraphNode = {
    nodeId: v4(),
    category: 'Compute',
    service: 'Lambda',
    position: { x: 170, y: 0 },
    terraform: { values: { function_name: name, package_type: 'Image', image_uri: lambdaStarterImage } },
  };
  const role: IAddGraphNode = {
    nodeId: v4(),
    category: 'Security-Identity-Compliance',
    service: 'Identity-and-Access-Management',
    position: { x: 170, y: 125 },
    terraform: {
      type: 'aws_iam_role',
      values: {
        name_prefix: name + '-',
        assume_role_policy: JSON.stringify({
          Version: '2012-10-17',
          Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }],
        }),
      },
    },
  };
  const executionRole: IGraphEdge = { source: role.nodeId, target: lambda.nodeId, relationship: 'reference:arn:role' };
  return { lambda, role, executionRole };
}

export const AWS_TEMPLATES: { [key: string]: ITemplate } = {
  S3: {
    name: 'S3',
    description:
      'Store your static files on S3 and make them publicly accessible.',
    pros: ['Simple', 'Highly scalable', 'Cost-effective'],
    cons: [
      'No https/ssl support',
      "Slow for users far from the bucket's region",
    ],
    graphBuilder: function () {
      const graphNodes: Array<IAddGraphNode> = [
        {
          nodeId: v4(),
          category: 'Storage',
          service: 'Simple-Storage-Service',
          terraform: { mode: 'website' },
        },
      ];
      const graphEdges: Array<IGraphEdge> = [];
      return { graphNodes, graphEdges } as IGraphBuilder;
    },
  },
  'S3+CloudFront': {
    name: 'S3 + CloudFront',
    description:
      'Store your static files on S3 and use CloudFront as a CDN to deliver your content.',
    pros: ['Highly scalable', 'Fast content delivery', 'Supports https/ssl'],
    cons: ['Complex setup', 'Not cost-effective for small projects'],
    graphBuilder: function () {
      const S3_ID = v4();
      const CLOUDFRONT_ID = v4();
      const graphNodes: Array<IAddGraphNode> = [
        {
          nodeId: CLOUDFRONT_ID,
          category: 'Networking-Content-Delivery',
          service: 'CloudFront',
          terraform: { mode: 'cdn' },
        },
        {
          nodeId: S3_ID,
          category: 'Storage',
          service: 'Simple-Storage-Service',
          terraform: { mode: 'website' },
        },
      ];
      const graphEdges: Array<IGraphEdge> = [
        { source: S3_ID, target: CLOUDFRONT_ID, bindings: [{ output: 'bucket_regional_domain_name', input: 'origin_domain_name' }] },
      ];
      return { graphNodes, graphEdges } as IGraphBuilder;
    },
  },
  'S3+CloudFront+Route53': {
    name: 'S3 + CloudFront + Route 53',
    description:
      'Store your static files on S3, use CloudFront as a CDN and Route 53 for DNS management.',
    pros: [
      'Highly scalable',
      'Fast content delivery',
      'Supports https/ssl',
      'Custom domain name support',
    ],
    cons: ['Complex setup', 'Not cost-effective for small projects'],
    graphBuilder: function () {
      const S3_ID = v4();
      const CLOUDFRONT_ID = v4();
      const ROUTE53_ID = v4();
      const graphNodes: Array<IAddGraphNode> = [
        {
          nodeId: ROUTE53_ID,
          category: 'Networking-Content-Delivery',
          service: 'Route-53',
          terraform: { mode: 'alias' },
        },
        {
          nodeId: CLOUDFRONT_ID,
          category: 'Networking-Content-Delivery',
          service: 'CloudFront',
          terraform: { mode: 'cdn' },
        },
        {
          nodeId: S3_ID,
          category: 'Storage',
          service: 'Simple-Storage-Service',
          terraform: { mode: 'website' },
        },
      ];
      const graphEdges: Array<IGraphEdge> = [
        { source: CLOUDFRONT_ID, target: ROUTE53_ID, bindings: [
          { output: 'domain_name', input: 'alias_name' },
          { output: 'hosted_zone_id', input: 'alias_zone_id' },
        ] },
        { source: S3_ID, target: CLOUDFRONT_ID, bindings: [{ output: 'bucket_regional_domain_name', input: 'origin_domain_name' }] },
      ];
      return { graphNodes, graphEdges } as IGraphBuilder;
    },
  },
  'Serverless API': {
    name: 'Serverless API',
    description: 'IAM-authenticated HTTP API backed by DynamoDB.',
    pros: ['IAM-authenticated API', 'Table-scoped permissions'],
    cons: ['Requires access to the configured ECR image'],
    graphBuilder() {
      const { lambda, role, executionRole } = lambdaWithRole('serverless-api');
      const api: IAddGraphNode = {
        nodeId: v4(), category: 'Application-Integration', service: 'API-Gateway',
        position: { x: 0, y: 0 },
        terraform: { type: 'aws_apigatewayv2_api', values: { name: 'serverless-api', protocol_type: 'HTTP' } },
      };
      const table: IAddGraphNode = {
        nodeId: v4(), category: 'Database', service: 'DynamoDB',
        position: { x: 340, y: 0 },
        terraform: { values: {
          name: 'serverless-api-items', billing_mode: 'PAY_PER_REQUEST', hash_key: 'id',
          attribute: [{ name: 'id', type: 'S' }],
        } },
      };
      return {
        graphNodes: [api, lambda, table, role],
        graphEdges: [
          { source: api.nodeId, target: lambda.nodeId, relationship: 'http-api-invokes-lambda', settings: { routeKey: 'ANY /items' } },
          { source: lambda.nodeId, target: table.nodeId, relationship: 'dynamo-read-write' },
          executionRole,
        ],
      };
    },
  },
  'Background Job Worker': {
    name: 'Background Job Worker',
    description: 'Process messages from an SQS queue.',
    pros: ['Queue-scoped permissions', 'Prewired event source mapping'],
    cons: ['Requires access to the configured ECR image'],
    graphBuilder() {
      const { lambda, role, executionRole } = lambdaWithRole('background-job-worker');
      const queue: IAddGraphNode = {
        nodeId: v4(), category: 'Application-Integration', service: 'Simple-Queue-Service',
        position: { x: 0, y: 0 },
        terraform: { values: { name: 'background-job-worker' } },
      };
      return {
        graphNodes: [queue, lambda, role],
        graphEdges: [
          { source: queue.nodeId, target: lambda.nodeId, relationship: 'sqs-triggers-lambda' },
          executionRole,
        ],
      };
    },
  },
  'File Upload Processor': {
    name: 'File Upload Processor',
    description: 'Process S3 uploads under incoming/. Enter the bucket owner account ID.',
    pros: ['Prefix-filtered notifications', 'Bucket-scoped invocation'],
    cons: ['Requires access to the configured ECR image and the bucket owner account ID'],
    graphBuilder() {
      const { lambda, role, executionRole } = lambdaWithRole('file-upload-processor');
      const bucket: IAddGraphNode = {
        nodeId: v4(), category: 'Storage', service: 'Simple-Storage-Service',
        position: { x: 0, y: 0 },
        terraform: { values: { bucket_prefix: 'file-upload-processor-' } },
      };
      return {
        graphNodes: [bucket, lambda, role],
        graphEdges: [
          { source: bucket.nodeId, target: lambda.nodeId, relationship: 's3-object-created-invokes-lambda', settings: { prefix: 'incoming/' } },
          executionRole,
        ],
      };
    },
  },
};
