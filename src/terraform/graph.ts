export const LAMBDA_DEFAULTS = { memory_size: 128, timeout: 3 };

export interface PortBinding {
  output: string;
  input: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  bindings?: PortBinding[];
  relationship?: string;
  settings?: Record<string, unknown>;
}

export interface ExportSettings {
  type?: string;
  mode?: 'resource' | 'website' | 'cdn' | 'alias';
  values?: Record<string, unknown>;
}

export interface ExportNode {
  category: string;
  service: string;
  settings?: ExportSettings;
  preserveLegacyAddresses?: boolean;
  legacyConfig?: Record<string, { value?: unknown }>;
  legacyDeploy?: Record<string, { value?: unknown }>;
}

export function defaultBindings(source: string, target: string): PortBinding[] {
  if (source === 'aws_s3_bucket' && target === 'aws_cloudfront_distribution') {
    return [{ output: 'bucket_regional_domain_name', input: 'origin_domain_name' }];
  }
  if (source === 'aws_cloudfront_distribution' && target === 'aws_route53_zone') return [
    { output: 'domain_name', input: 'alias_name' },
    { output: 'hosted_zone_id', input: 'alias_zone_id' },
  ];
  return [];
}

export interface ExportGraph {
  version: 1;
  region: string;
  nodes: Record<string, ExportNode>;
  edges: GraphEdge[];
}

