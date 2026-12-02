import catalog from '@/schema/aws/schema';
import targets from './aws-targets.json';
import providerSchema from './aws-provider-schema.json';

const hasOwn = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

export const AWS_PROVIDER_VERSION = '5.100.0';
export type ValueType = string | [string, ValueType | ValueType[] | Record<string, ValueType>];
export interface Attribute {
  type?: ValueType;
  nested?: Block & { mode: string };
  required?: true;
  optional?: true;
  computed?: true;
  sensitive?: true;
}
export interface Block {
  attributes: Record<string, Attribute>;
  blocks: Record<string, Block & { mode: string; min?: number; max?: number }>;
}

export const resources: Record<string, Block> = providerSchema as unknown as Record<string, Block>;
interface ModuleDefinition {
  source: string;
  version: string;
  schema: Block;
}

export const modules: Record<string, ModuleDefinition> = {
  'module:s3-bucket': {
    source: 'terraform-aws-modules/s3-bucket/aws',
    version: '4.11.0',
    schema: {
      attributes: {
        bucket: { type: 'string', required: true },
        force_destroy: { type: 'bool', optional: true },
        tags: { type: ['map', 'string'], optional: true },
        s3_bucket_id: { type: 'string', computed: true },
        s3_bucket_arn: { type: 'string', computed: true },
        s3_bucket_bucket_regional_domain_name: { type: 'string', computed: true },
      },
      blocks: {},
    },
  },
};

export function variantSchema(type: string): Block {
  return modules[type]?.schema ?? resources[type];
}

const mappings: Record<string, string[]> = {
  ...targets,
  'Simple-Storage-Service': [...targets['Simple-Storage-Service'], 'module:s3-bucket'],
};
const annotations: Record<string, string> = {
  Support: 'AWS account support offering',
  Snowball: 'Physical device fulfillment',
  Snowcone: 'Physical device fulfillment',
  'Snowball-Edge': 'Physical device fulfillment',
  Snowmobile: 'Physical infrastructure transfer',
  'Elastic-Fabric-Adapter': 'Requires a compatible instance and interface configuration',
};

export function catalogHas(category: string, service: string): boolean {
  return hasOwn(catalog, category) && hasOwn(catalog[category], service);
}

export function variants(category: string, service: string): string[] {
  if (!catalogHas(category, service)) return [];
  if (hasOwn(annotations, service)) return [];
  return (mappings[service] ?? []).filter((type) => hasOwn(resources, type) || hasOwn(modules, type));
}

export function omissionReason(service: string): string {
  return (hasOwn(annotations, service) ? annotations[service] : undefined) ?? (hasOwn(mappings, service)
    ? 'No mapped resource in the pinned AWS provider'
    : 'No supported Terraform variant in this catalog');
}

export function coverage() {
  return Object.entries(catalog).flatMap(([category, entries]) =>
    Object.keys(entries).map((service) => {
      const types = variants(category, service);
      return { category, service, types, reason: types.length ? undefined : omissionReason(service) };
    }),
  );
}

export function writable(attribute: Attribute): boolean {
  return !attribute.computed || !!attribute.optional || !!attribute.required;
}

