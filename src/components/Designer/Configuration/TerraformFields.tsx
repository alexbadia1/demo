import { useId, useState } from 'react';
import { writable } from '@/terraform/catalog';
import type { Attribute, Block, ValueType } from '@/terraform/catalog';
import { own, record } from '@/terraform/hcl';
import type { FieldHint } from './fieldHints';

export const control = 'w-full min-w-0 rounded border border-figmaBorder bg-figmaBlack p-2 text-white';
export const labelStyle = 'block text-xs text-textGrey';
const link = 'text-xs text-white underline disabled:opacity-40';

interface FieldSchema extends Attribute {
  min?: number;
  max?: number;
}

type Update = (value: unknown) => void;

function title(key: string) {
  return key.replace(/_/g, ' ').replace(/^./, (first) => first.toUpperCase());
}

function assign(values: Record<string, unknown>, key: string, value: unknown) {
  const result = { ...values, [key]: value };
  if (value === undefined) delete result[key];
  return result;
}

function JsonEditor({ label, value, update, asString = false }: {
  label: string;
  value: unknown;
  update: Update;
  asString?: boolean;
}) {
  const [draft, setDraft] = useState<string | undefined>();
  const [error, setError] = useState(false);
  const current = asString && typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value, null, 2);
  return <div className="space-y-1">
    <textarea aria-label={label + ' JSON'} className={control + ' font-mono text-xs'} rows={5}
      value={draft ?? current} aria-invalid={error} spellCheck={false}
      onChange={(event) => { setDraft(event.target.value); setError(false); }} />
    <button type="button" className={link} disabled={draft === undefined} onClick={() => {
      if (draft === undefined) return;
      try {
        const parsed = draft.trim() ? JSON.parse(draft) : undefined;
        update(asString && parsed !== undefined ? draft : parsed);
        setDraft(undefined);
        setError(false);
      } catch {
        setError(true);
      }
    }}>Apply JSON</button>
    {error && <p role="alert" className="text-xs text-red-300">Enter valid JSON.</p>}
  </div>;
}

interface FieldProps {
  name: string;
  path: string;
  field: FieldSchema;
  value: unknown;
  update: Update;
  hints: Record<string, FieldHint>;
  optional: boolean;
  root: Record<string, unknown>;
}

function seed(field: FieldSchema): unknown {
  if (field.nested) return {};
  if (field.type === 'bool') return false;
  if (field.type === 'number') return 0;
  if (field.type === 'string') return '';
  if (Array.isArray(field.type) && ['list', 'set', 'tuple'].includes(field.type[0])) return [];
  if (Array.isArray(field.type) && ['map', 'object'].includes(field.type[0])) return {};
  return null;
}

export function TerraformField(props: FieldProps) {
  const { field, name, path, value, update, hints } = props;
  const id = useId();
  const hint = hints[path] ?? {};
  const label = (hint.label ?? title(name)) + (hint.unit ? ' (' + hint.unit + ')' : '');
  const required = hint.required ?? (field.required || !!field.min);
  const reset = !required && value !== undefined && <button type="button" className={link} onClick={() => update(undefined)}>Reset to default</button>;
  const type = field.type;
  const nested = field.nested;
  if (nested || Array.isArray(type)) {
    return <details className="rounded border border-figmaBorder p-2">
      <summary className="cursor-pointer text-xs text-white">
        {label}{required && ' *'}{Array.isArray(value) ? ' (' + value.length + ')' : record(value) ? ' (' + Object.keys(value).length + ')' : ''}
      </summary>
      <div className="mt-2 space-y-2">
        {hint.help && <p className={labelStyle}>{hint.help}</p>}
        {field.min !== undefined && <p className={labelStyle}>Minimum entries: {field.min}</p>}
        <StructuredField {...props} label={label} />
        <details className="text-xs text-textGrey">
          <summary className="cursor-pointer">Advanced JSON</summary>
          <JsonEditor label={label} value={value} update={update} />
        </details>
        {reset}
      </div>
    </details>;
  }

  return <div className="space-y-1">
    <label className={labelStyle} htmlFor={id}>{label}{required && ' *'}</label>
    {hint.help && <p className={labelStyle} id={id + '-hint'}>{hint.help}</p>}
    {hint.json ? <div id={id}><JsonEditor label={label} value={value} update={update} asString /></div>
      : hint.choices ? <select id={id} className={control} value={typeof value === 'string' ? value : ''}
        onChange={(event) => update(event.target.value || undefined)}>
        <option value="">{required ? 'Select a value' : 'Use provider default'}</option>
        {typeof value === 'string' && value && !own(hint.choices, value) && <option value={value}>{value}</option>}
        {Object.entries(hint.choices).map(([choice, text]) => <option key={choice} value={choice}>{text}</option>)}
      </select>
      : type === 'bool' ? <div className="flex items-center gap-2">
        <input id={id} type="checkbox" className="toggle toggle-sm" checked={value === true}
          onChange={(event) => update(event.target.checked)} />
        <span className={labelStyle}>{value === undefined ? 'Use provider default' : value ? 'Enabled' : 'Disabled'}</span>
        {value === undefined && <button type="button" className={link} onClick={() => update(false)}>Disable</button>}
      </div>
      : type === 'number' ? <>
        <input id={id} type="number" className={control} min={hint.min} max={hint.max} step={hint.step ?? 'any'}
          value={typeof value === 'number' ? value : ''} aria-describedby={hint.help ? id + '-hint' : undefined}
          onChange={(event) => update(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : undefined)} />
        {hint.slider && hint.min !== undefined && hint.max !== undefined && <input type="range" className="w-full"
          aria-label={label + ' slider'} min={hint.min} max={hint.max} step={hint.step ?? 1}
          value={typeof value === 'number' ? value : hint.min}
          onChange={(event) => update(event.target.valueAsNumber)} />}
        {typeof value === 'number' && ((hint.min !== undefined && value < hint.min) || (hint.max !== undefined && value > hint.max))
          && <p role="alert" className="text-xs text-red-300">Enter a value from {hint.min} to {hint.max}.</p>}
      </>
      : type === 'string' ? <input id={id} type={field.sensitive ? 'password' : 'text'} className={control}
        value={typeof value === 'string' ? value : ''} aria-describedby={hint.help ? id + '-hint' : undefined}
        onChange={(event) => update(event.target.value || undefined)} />
      : <div id={id}><JsonEditor label={label} value={value} update={update} /></div>}
    {reset}
  </div>;
}

function MapKey({ name, rename }: { name: string; rename: (next: string) => boolean }) {
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState(false);
  const commit = () => setError(!rename(draft));
  return <div>
    <input aria-label="Key" className={control} value={draft} aria-invalid={error}
      onChange={(event) => { setDraft(event.target.value); setError(false); }}
      onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    {error && <p role="alert" className="text-xs text-red-300">This key already exists.</p>}
  </div>;
}

function StructuredField(props: FieldProps & { label: string }) {
  const { field, value, update, path, label } = props;
  const type = Array.isArray(field.type) ? field.type : undefined;
  const mode = field.nested?.mode ?? type?.[0];
  const item: FieldSchema = field.nested ? { nested: { ...field.nested, mode: 'single' } } : { type: type?.[1] as ValueType | undefined };
  const renderItem = (name: string, value: unknown, update: Update, fieldOverride = item, itemPath = field.nested ? path : path + '.*') =>
    <TerraformField {...props} field={fieldOverride} name={name} path={itemPath} value={value} update={update} />;
  if ((mode === 'single' || mode === 'group') && field.nested) {
    if (value === undefined) return <button type="button" className={link} onClick={() => update({})}>Add {label.toLowerCase()}</button>;
    if (!record(value)) return <p className={labelStyle}>Edit this value in Advanced JSON.</p>;
    return <TerraformForm {...props} block={field.nested} values={value} update={update} />;
  }
  if (mode === 'list' || mode === 'set' || mode === 'tuple') {
    if (value !== undefined && !Array.isArray(value)) return <p className={labelStyle}>Edit this value in Advanced JSON.</p>;
    const entries = Array.isArray(value) ? value : [];
    const tuple = mode === 'tuple' ? type?.[1] as ValueType[] : undefined;
    if (tuple && value === undefined) return <button type="button" className={link} onClick={() => update(tuple.map((type) => seed({ type })))}>Add {label.toLowerCase()}</button>;
    return <>
      {entries.map((entry, index) => {
        const schema = tuple ? { type: tuple[index] } : item;
        return <div key={index} className="space-y-1 rounded border border-figmaBorder p-2">
          {renderItem('Item ' + (index + 1), entry, (next) => update(entries.map((old, i) => i === index ? next ?? seed(schema) : old)), schema)}
          {!tuple && <button type="button" className={link} onClick={() => {
            const next = entries.filter((_, i) => i !== index);
            update(next);
          }}>Remove item {index + 1}</button>}
        </div>;
      })}
      {!tuple && <button type="button" className={link} disabled={field.max !== undefined && entries.length >= field.max}
        onClick={() => update([...entries, seed(item)])}>Add item</button>}
    </>;
  }
  if (mode === 'map' || mode === 'object') {
    if (value !== undefined && !record(value)) return <p className={labelStyle}>Edit this value in Advanced JSON.</p>;
    const values = record(value) ? value : {};
    if (mode === 'object') {
      const fields = type?.[1] as Record<string, ValueType>;
      if (value === undefined) return <button type="button" className={link}
        onClick={() => update(Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, seed({ type })])))}>
        Add {label.toLowerCase()}
      </button>;
      return <>{Object.entries(fields).map(([key, type]) => <div key={key}>
        {renderItem(key, values[key], (next) => update({ ...values, [key]: next ?? seed({ type }) }), { type, required: true }, path + '.' + key)}
      </div>)}</>;
    }
    return <>
      {Object.keys(values).map((key) => <div key={key} className="space-y-1 rounded border border-figmaBorder p-2">
        <MapKey name={key} rename={(next) => {
          if (next === key) return true;
          if (own(values, next)) return false;
          update(assign({ ...values, [next]: values[key] }, key, undefined));
          return true;
        }} />
        {renderItem('Value', values[key], (next) => update({ ...values, [key]: next ?? seed(item) }))}
        <button type="button" className={link} onClick={() => {
          const next = assign(values, key, undefined);
          update(next);
        }}>Remove entry</button>
      </div>)}
      <button type="button" className={link} onClick={() => {
        let index = 1;
        while (own(values, 'key_' + index)) index++;
        update({ ...values, ['key_' + index]: seed(item) });
      }}>Add entry</button>
    </>;
  }
  return <p className={labelStyle}>Edit this value in Advanced JSON.</p>;
}

export function TerraformForm({ block, values, update, hints, optional, path = '', root = values, bound }: {
  block: Block;
  values: Record<string, unknown>;
  update: (values: Record<string, unknown>) => void;
  hints: Record<string, FieldHint>;
  optional: boolean;
  path?: string;
  root?: Record<string, unknown>;
  bound?: Set<string>;
}) {
  const fields: [string, FieldSchema][] = [
    ...Object.entries(block.attributes).filter(([, attr]) => writable(attr)),
    ...Object.entries(block.blocks).map(([key, child]): [string, FieldSchema] => [key, { nested: child, min: child.min, max: child.max }]),
  ];
  return <div className="space-y-2">
    {fields.map(([key, field]) => {
      const fieldPath = path ? path + '.' + key : key;
      const hint = hints[fieldPath];
      const value = own(values, key) ? values[key] : undefined;
      if (bound?.has(key)) return <p key={key} className={labelStyle}>{hint?.label ?? title(key)} · Connected</p>;
      if (value === undefined && !field.required && !field.min
          && (!(optional || hint?.common || key === 'tags') || hint?.showWhen?.(root) === false)) return null;
      return <TerraformField key={key} name={key} path={fieldPath} field={field} hints={hints} optional={optional}
        root={root} value={value} update={(next) => update(assign(values, key, next))} />;
    })}
  </div>;
}

