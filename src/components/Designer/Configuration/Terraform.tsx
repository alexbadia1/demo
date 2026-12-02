import { useState } from 'react';
import type { IService } from '@/redux/designer/models';
import { useAppDispatch, useAppSelector } from '@/redux/hooks';
import { addGraphEdge, edgeKey, getGraph, setFocusedNodeId, updateGraphNode } from '@/redux/designer/slice/graphSlice';
import { omissionReason, variants, variantSchema, writable } from '@/terraform/catalog';
import { defaultBindings, LAMBDA_DEFAULTS } from '@/terraform/graph';
import { relationshipOptions } from '@/terraform/relationships';
import { accountRules } from '@/terraform/account-defaults';
import type { ExportSettings, PortBinding } from '@/terraform/graph';

import { control, labelStyle as fieldLabel, TerraformField, TerraformForm } from './TerraformFields';
import { fieldHints } from './fieldHints';

export default function TerraformSettings({ node, nodeId }: { node: IService; nodeId: string }) {
  const dispatch = useAppDispatch();
  const graph = useAppSelector(getGraph);
  const service = node.catalogKey ?? node.id;
  const types = variants(node.category, service);
  const type = node.terraform?.type ?? types[0];
  const mode = node.terraform?.mode ?? 'resource';
  const [optional, setOptional] = useState(false);
  function save(settings: ExportSettings) {
    dispatch(updateGraphNode({ nodeId, updatedSchema: { ...node, terraform: settings } }));
  }

  const block = type ? variantSchema(type) : undefined;
  const preset = type === 'aws_s3_bucket' ? 'website'
    : type === 'aws_cloudfront_distribution' ? 'cdn'
    : type === 'aws_route53_zone' ? 'alias' : undefined;
  const connections = Object.values(graph.graphEdges).filter((edge) => edge.source === nodeId || edge.target === nodeId);
  const visibleConnections = graph.focusedEdgeKey
    ? connections.filter((edge) => edgeKey(edge) === graph.focusedEdgeKey)
    : connections;
  const bound = new Set(connections.flatMap((edge) => !edge.relationship && edge.target === nodeId
    ? edge.bindings?.map((binding) => binding.input) ?? [] : []));

  return (
    <div className="p-3 space-y-3">
      {graph.focusedEdgeKey && <button type="button" className="text-xs text-white underline"
        onClick={() => dispatch(setFocusedNodeId(nodeId))}>Back to service settings</button>}
      {!graph.focusedEdgeKey && !block && <p className="text-sm text-textGrey">Diagram only. {omissionReason(service)}.</p>}
      {!graph.focusedEdgeKey && block && <>
      <label className={fieldLabel}>
        Terraform variant
        <select className={control} value={type} onChange={(event) => save({ type: event.target.value })}>
          {types.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>
      {preset && <label className={fieldLabel}>
        Configuration mode
        <select className={control} value={mode} onChange={(event) => save({ ...node.terraform, type, mode: event.target.value as ExportSettings['mode'] })}>
          <option value="resource">Resource fields</option>
          <option value={preset}>{preset === 'website' ? 'Static website bucket' : preset === 'cdn' ? 'Static website CDN' : 'Static website DNS'}</option>
        </select>
      </label>}
      {mode === 'resource' ? <>
        <label className={fieldLabel}>
          <input type="checkbox" checked={optional} onChange={(event) => setOptional(event.target.checked)} /> Show optional fields
        </label>
        <TerraformForm key={type} block={block} values={type === 'aws_lambda_function'
          ? { ...LAMBDA_DEFAULTS, ...node.terraform?.values } : node.terraform?.values ?? {}}
          update={(values) => save({ ...node.terraform, values })} hints={{
            ...Object.fromEntries((accountRules[type] ?? []).map(({ path, when }) => [path, {
              required: false,
              help: when ? 'Uses the deployment account when this field applies.' : 'Leave blank to use the deployment account.',
            }])),
            ...fieldHints[type],
          }} optional={optional} bound={bound} />
      </> : <PresetFields node={node} mode={mode}
        update={(updatedSchema) => dispatch(updateGraphNode({ nodeId, updatedSchema }))} />}
      </>}
      {visibleConnections.map((edge) => {
        const source = graph.graphNodes[edge.source];
        const target = graph.graphNodes[edge.target];
        if (!source || !target) return null;
        const sourceType = source.terraform?.type ?? variants(source.category, source.catalogKey ?? source.id)[0];
        const targetType = target.terraform?.type ?? variants(target.category, target.catalogKey ?? target.id)[0];
        const targetMode = target.terraform?.mode ?? 'resource';
        const defaults = sourceType && targetType && targetMode !== 'resource' ? defaultBindings(sourceType, targetType) : [];
        const bindings = edge.bindings ?? defaults;
        const options = sourceType && targetType ? relationshipOptions(
          { type: sourceType, mode: source.terraform?.mode ?? 'resource' }, { type: targetType, mode: targetMode },
        ) : [];
        const selected = options.find(({ id }) => id === edge.relationship);
        const selection = edge.relationship ?? (bindings.length || edge.bindings ? 'manual' : 'visual');
        const incoming = edge.target === nodeId;
        const write = (next: PortBinding[]) => dispatch(addGraphEdge({ ...edge, relationship: undefined, bindings: next }));
        const outputFields = sourceType ? Object.entries(variantSchema(sourceType).attributes).filter(([, field]) => field.type && !field.sensitive) : [];
        return <fieldset key={edgeKey(edge)} className="space-y-2 border border-figmaBorder p-2">
          <legend className="text-xs text-textGrey">{source.id} → {target.id}</legend>
          <label className={fieldLabel}>Relationship
            <select className={control} value={selection} onChange={(event) => {
              const choice = event.target.value;
              dispatch(addGraphEdge({
                source: edge.source, target: edge.target,
                relationship: choice === 'manual' ? undefined : choice,
                bindings: choice === 'manual' ? (edge.bindings?.length ? edge.bindings : defaults) : edge.bindings,
                settings: Object.fromEntries((options.find(({ id }) => id === choice)?.settings ?? [])
                  .filter(({ key }) => edge.settings?.[key] !== undefined).map(({ key }) => [key, edge.settings?.[key]])),
              }));
            }}>
              <option value="visual">Diagram only</option>
              {sourceType && targetType && <option value="manual">Manual bindings</option>}
              {edge.relationship && edge.relationship !== 'visual' && !selected &&
                <option value={edge.relationship}>Unavailable relationship</option>}
              {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          {selected && <p className={fieldLabel}>{selected.description}</p>}
          {selected?.actions && <p className={fieldLabel}>Permissions granted: {selected.actions.join(', ')}</p>}
          {selected?.settings?.map(({ key, label, defaultValue }) => <label key={key} className={fieldLabel}>{label}
            <input className={control} value={typeof edge.settings?.[key] === 'string' ? String(edge.settings[key]) : ''} placeholder={defaultValue}
              onChange={(event) => {
                const settings = { ...edge.settings };
                if (event.target.value) settings[key] = event.target.value;
                else delete settings[key];
                dispatch(addGraphEdge({ ...edge, settings }));
              }} />
          </label>)}
          {selection === 'manual' && !incoming && <p className={fieldLabel}>Select the destination to edit its bindings.</p>}
          {selection === 'manual' && incoming && <>
          {bindings.map((binding) => <div key={binding.input} className="text-xs text-white flex justify-between gap-2">
            <span className="break-all">{binding.output} → {binding.input}</span>
            <button type="button" className="underline" onClick={() => write(bindings.filter((item) => item !== binding))}>Remove</button>
          </div>)}
          {targetMode === 'resource' && block && <BindingPicker outputs={outputFields.map(([key, field]) => [key, JSON.stringify(field.type)])}
            inputs={Object.entries(block.attributes).filter(([key, field]) => writable(field) && field.type && !bound.has(key))
              .map(([key, field]) => [key, JSON.stringify(field.type)])}
            add={(binding) => write([...bindings, binding])} />}
          {defaults.length > 0 && !bindings.length && <button type="button" className="text-xs underline text-white" onClick={() => write(defaults)}>Use preset connection</button>}
          </>}
        </fieldset>;
      })}
    </div>
  );
}

const presetFields = {
  website: [
    { group: 'config', key: 'bucket_name', type: 'string', label: 'Bucket name prefix' },
    { group: 'config', key: 'versioning', type: 'bool', label: 'Bucket versioning' },
    { group: 'deploy', key: 'build_directory', type: 'string', label: 'Build directory', help: 'Path relative to the Terraform project, such as build or dist.' },
  ],
  cdn: [{ group: 'config', key: 'name', type: 'string', label: 'Distribution comment' }],
  alias: [{ group: 'config', key: 'domain', type: 'string', label: 'Domain name', help: 'Use a domain you control, such as example.com.' }],
} as const;

function PresetFields({ node, mode, update }: {
  node: IService;
  mode: keyof typeof presetFields;
  update: (node: IService) => void;
}) {
  return <section className="space-y-3">
    <h3 className="text-sm text-white">Preset settings</h3>
    {presetFields[mode].map((item) => {
      const { group, key, type, label } = item;
      const property = node[group][key];
      const required = key === 'bucket_name' || key === 'domain';
      return <TerraformField key={key} name={key} path={key} field={{ type, required: required ? true : undefined }}
        value={property?.value} hints={{ [key]: { label, help: 'help' in item ? item.help : undefined } }} optional={false} root={{}}
        update={(value) => update({
          ...node,
          [group]: { ...node[group], [key]: { ...property, value } },
        })} />;
    })}
  </section>;
}

function BindingPicker({ outputs, inputs, add }: {
  outputs: [string, string][];
  inputs: [string, string][];
  add: (binding: PortBinding) => void;
}) {
  const [output, setOutput] = useState('');
  const [input, setInput] = useState('');
  const type = outputs.find(([name]) => name === output)?.[1];
  const compatible = inputs.filter(([, fieldType]) => fieldType === type);
  if (!outputs.length || !inputs.length) return null;
  return <>
    <select aria-label="Source output" className={control} value={output} onChange={(event) => { setOutput(event.target.value); setInput(''); }}>
      <option value="">Source output</option>
      {outputs.map(([name]) => <option key={name}>{name}</option>)}
    </select>
    <select aria-label="Destination input" className={control} value={input} onChange={(event) => setInput(event.target.value)}>
      <option value="">Destination input</option>
      {compatible.map(([name]) => <option key={name}>{name}</option>)}
    </select>
    <button type="button" className="text-xs underline text-white" disabled={!compatible.some(([name]) => name === input)}
      onClick={() => { add({ output, input }); setOutput(''); setInput(''); }}>Bind ports</button>
  </>;
}

