import { v4 } from 'uuid';
import type { Design, GraphState } from '@/redux/designer/slice/graphSlice';
import { addGraphEdge, addGraphNode, graphReducer } from '@/redux/designer/slice/graphSlice';
import type { ITemplate } from './aws';

const prefix = 'stratus.template.';
type TemplateStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem'>;

export interface Version {
  number: number;
  savedAt: string;
  design: Design;
}

export interface Template {
  schemaVersion: 1;
  id: string;
  name: string;
  updatedAt: string;
  revision: string;
  draft: Design;
  versions: Version[];
}

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function validDesign(value: unknown): value is Design {
  if (!object(value) || !object(value.graphNodes) || !object(value.graphEdges) || !object(value.positions)) return false;
  const { graphNodes, graphEdges, positions } = value;
  const hasNode = (id: string) => Object.prototype.hasOwnProperty.call(graphNodes, id);
  return Object.values(graphNodes).every((node) => object(node) && typeof node.id === 'string' && typeof node.category === 'string'
    && object(node.config) && object(node.deploy) && (node.terraform === undefined || object(node.terraform)))
    && Object.values(graphEdges).every((edge) => object(edge) && typeof edge.source === 'string'
      && typeof edge.target === 'string' && hasNode(edge.source) && hasNode(edge.target)
      && (edge.bindings === undefined || (Array.isArray(edge.bindings) && edge.bindings.every((binding) =>
        object(binding) && typeof binding.input === 'string' && typeof binding.output === 'string'))))
    && Object.entries(positions).every(([id, point]) => hasNode(id) && object(point)
      && typeof point.x === 'number' && Number.isFinite(point.x) && typeof point.y === 'number' && Number.isFinite(point.y));
}

export function readTemplate(storage: TemplateStorage, id: string): Template {
  const text = storage.getItem(prefix + id);
  if (!text) throw new Error('This template was not found in this browser.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('This template contains unreadable saved data.');
  }
  if (!object(value) || value.schemaVersion !== 1 || value.id !== id || typeof value.name !== 'string'
    || typeof value.revision !== 'string' || typeof value.updatedAt !== 'string' || !validDesign(value.draft)
    || !Array.isArray(value.versions) || !value.versions.every((version, index) => object(version)
      && version.number === index + 1 && typeof version.savedAt === 'string'
      && validDesign(version.design))) throw new Error('This template uses an unsupported saved format.');
  return value as unknown as Template;
}

export function listTemplates(storage: TemplateStorage) {
  const templates: Template[] = [];
  let unreadable = 0;
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      templates.push(readTemplate(storage, key.slice(prefix.length)));
    } catch {
      unreadable++;
    }
  }
  templates.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name));
  return { templates, unreadable };
}

export function captureDesign(state: GraphState): Design {
  return { graphNodes: state.graphNodes, graphEdges: state.graphEdges, positions: state.positions };
}

export function starterDesign(template: ITemplate): Design {
  const { graphNodes, graphEdges } = template.graphBuilder();
  let state = graphReducer(undefined, { type: 'init' });
  graphNodes.forEach((node, index) => {
    state = graphReducer(state, addGraphNode({ ...node, position: node.position ?? { x: index * 145, y: index * 55 } }));
  });
  graphEdges.forEach((edge) => { state = graphReducer(state, addGraphEdge(edge)); });
  return captureDesign(state);
}

function writeTemplate(storage: TemplateStorage, record: Template): Template {
  const serialized = JSON.stringify(record);
  const saved = JSON.parse(serialized) as Template;
  if (!validDesign(saved.draft)) throw new Error('The current design cannot be saved.');
  try {
    storage.setItem(prefix + record.id, serialized);
  } catch {
    throw new Error('Could not save locally. Check that browser storage is available and has free space.');
  }
  return saved;
}

export function createTemplate(storage: TemplateStorage, name: string, draft?: Design) {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 80) throw new Error('Enter a template name of 1 to 80 characters.');
  return writeTemplate(storage, {
    schemaVersion: 1, id: v4(), name: cleanName, updatedAt: new Date().toISOString(), revision: v4(),
    draft: draft ?? captureDesign(graphReducer(undefined, { type: 'init' })), versions: [],
  });
}

export function updateTemplate(storage: TemplateStorage, expected: Template, draft: Design, options: { name?: string; saveVersion?: boolean } = {}): Template {
  const latest = readTemplate(storage, expected.id);
  if (latest.revision !== expected.revision) throw new Error('This template changed in another tab. Reopen it to load the latest saved draft.');
  const updatedAt = new Date().toISOString();
  const name = options.name === undefined ? latest.name : options.name.trim();
  if (!name || name.length > 80) throw new Error('Enter a template name of 1 to 80 characters.');
  const versions = latest.versions.map(({ number, savedAt, design }) => ({ number, savedAt, design }));
  if (options.saveVersion) versions.push({ number: versions.length + 1, savedAt: updatedAt, design: draft });
  return writeTemplate(storage, { ...latest, name, draft, versions, updatedAt, revision: v4() });
}

export function sameDesign(left: Design, right: Design) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function deleteTemplate(storage: TemplateStorage & Pick<Storage, 'removeItem'>, expected: Template) {
  if (readTemplate(storage, expected.id).revision !== expected.revision) {
    throw new Error('This template changed in another tab. Review the latest version before deleting it.');
  }
  storage.removeItem(prefix + expected.id);
}

