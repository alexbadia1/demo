import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { RootState } from '../../store';
import type { IGraphEdge, IService } from '../models';
import type { IAddGraphNode, IUpdateGraphNode } from '../payload';
import { LAMBDA_DEFAULTS } from '@/terraform/graph';
import type { ExportGraph } from '@/terraform/graph';
import AWS_SCHEMAS from '@/schema/aws/schema';
import _ from 'lodash';

export interface Design {
  positions: Record<string, { x: number; y: number }>;
  graphNodes: Record<string, IService>;
  graphEdges: Record<string, IGraphEdge>;
}

export interface GraphState extends Design {
  focusedNodeId: string | null;
  focusedEdgeKey: string | null;
}
const initialState: GraphState = { focusedNodeId: null, focusedEdgeKey: null, graphNodes: {}, graphEdges: {}, positions: {} };
export const edgeKey = ({ source, target }: Pick<IGraphEdge, 'source' | 'target'>) => JSON.stringify([source, target]);

export const graphSlice = createSlice({
  name: 'graph',
  initialState,
  reducers: {
    setFocusedNodeId: (state, action: PayloadAction<string>) => {
      if (state.graphNodes[action.payload]) state.focusedNodeId = action.payload;
      state.focusedEdgeKey = null;
    },
    removeFocusedNodeId: (state) => {
      state.focusedNodeId = null;
      state.focusedEdgeKey = null;
    },
    focusGraphEdge: (state, action: PayloadAction<string>) => {
      const edge = state.graphEdges[action.payload];
      if (edge) {
        state.focusedEdgeKey = action.payload;
        state.focusedNodeId = edge.target;
      }
    },
    addGraphNode: (state, action: PayloadAction<IAddGraphNode>) => {
      const { category, service, nodeId, terraform, position } = action.payload;
      const template = AWS_SCHEMAS[category]?.[service];
      if (!template) return;
      const settings = category === 'Compute' && service === 'Lambda'
        && (!terraform?.type || terraform.type === 'aws_lambda_function')
        ? { ...terraform, values: { ...LAMBDA_DEFAULTS, ...terraform?.values } }
        : terraform;
      state.graphNodes[nodeId] = { ..._.cloneDeep(template), catalogKey: service, ...(settings ? { terraform: settings } : {}) };
      if (position) state.positions[nodeId] = position;
    },
    updateGraphNode: (state, action: PayloadAction<IUpdateGraphNode>) => {
      const { nodeId, updatedSchema } = action.payload;
      if (state.graphNodes[nodeId]) state.graphNodes[nodeId] = updatedSchema;
    },
    removeGraphNode: (state, action: PayloadAction<string>) => {
      delete state.graphNodes[action.payload];
      delete state.positions[action.payload];
      if (state.focusedNodeId === action.payload) state.focusedNodeId = null;
      for (const [key, edge] of Object.entries(state.graphEdges)) {
        if (edge.source === action.payload || edge.target === action.payload) {
          delete state.graphEdges[key];
          if (state.focusedEdgeKey === key) state.focusedEdgeKey = null;
        }
      }
    },
    addGraphEdge: (state, action: PayloadAction<IGraphEdge>) => {
      const edge = action.payload;
      if (state.graphNodes[edge.source] && state.graphNodes[edge.target]) {
        const previous = state.graphEdges[edgeKey(edge)];
        state.graphEdges[edgeKey(edge)] = {
          ...edge,
          sourceHandle: edge.sourceHandle === undefined ? previous?.sourceHandle : edge.sourceHandle,
          targetHandle: edge.targetHandle === undefined ? previous?.targetHandle : edge.targetHandle,
        };
      }
    },
    removeGraphEdge: (state, action: PayloadAction<IGraphEdge>) => {
      const key = edgeKey(action.payload);
      delete state.graphEdges[key];
      if (state.focusedEdgeKey === key) state.focusedEdgeKey = null;
    },
    setPositions: (state, action: PayloadAction<Design['positions']>) => {
      for (const [id, position] of Object.entries(action.payload)) {
        if (state.graphNodes[id]) state.positions[id] = position;
      }
    },
    loadDesign: (_, action: PayloadAction<Design>) => ({ ...action.payload, focusedNodeId: null, focusedEdgeKey: null }),
    reset: () => initialState,
  },
});

export const {
  setFocusedNodeId, removeFocusedNodeId, focusGraphEdge, addGraphNode, updateGraphNode,
  removeGraphNode, addGraphEdge, removeGraphEdge, setPositions, loadDesign, reset,
} = graphSlice.actions;

export const getFocusedNodeId = (state: RootState) => state.graph.focusedNodeId;
export const getFocusedSchema = (state: RootState) =>
  state.graph.focusedNodeId ? state.graph.graphNodes[state.graph.focusedNodeId] : undefined;
export const getGraph = (state: RootState) => state.graph;
export const graphReducer = graphSlice.reducer;

export function exportGraph(graph: Design, region: string): ExportGraph {
  return {
    version: 1,
    region,
    nodes: Object.fromEntries(Object.entries(graph.graphNodes).map(([id, node]) => [id, {
      category: node.category,
      service: node.catalogKey ?? node.id,
      settings: node.terraform,
      legacyConfig: node.config,
      legacyDeploy: node.deploy,
    }])),
    edges: Object.values(graph.graphEdges),
  };
}
