import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { RootState } from '../../store';
import type { IGraphEdge, IService } from '../models';
import type { IAddGraphNode, IUpdateGraphNode } from '../payload';
import type { ExportGraph } from '@/terraform/graph';
import AWS_SCHEMAS from '@/schema/aws/schema';
import _ from 'lodash';

export interface GraphState {
  focusedNodeId: string | null;
  graphNodes: Record<string, IService>;
  graphEdges: Record<string, IGraphEdge>;
}

const initialState: GraphState = { focusedNodeId: null, graphNodes: {}, graphEdges: {} };
const edgeKey = ({ source, target }: IGraphEdge) => JSON.stringify([source, target]);

export const graphSlice = createSlice({
  name: 'graph',
  initialState,
  reducers: {
    setFocusedNodeId: (state, action: PayloadAction<string>) => {
      if (state.graphNodes[action.payload]) state.focusedNodeId = action.payload;
    },
    removeFocusedNodeId: (state) => {
      state.focusedNodeId = null;
    },
    addGraphNode: (state, action: PayloadAction<IAddGraphNode>) => {
      const { category, service, nodeId, terraform } = action.payload;
      const template = AWS_SCHEMAS[category]?.[service];
      if (!template) return;
      state.graphNodes[nodeId] = { ..._.cloneDeep(template), catalogKey: service, ...(terraform ? { terraform } : {}) };
    },
    updateGraphNode: (state, action: PayloadAction<IUpdateGraphNode>) => {
      const { nodeId, updatedSchema } = action.payload;
      if (state.graphNodes[nodeId]) state.graphNodes[nodeId] = updatedSchema;
    },
    removeGraphNode: (state, action: PayloadAction<string>) => {
      delete state.graphNodes[action.payload];
      if (state.focusedNodeId === action.payload) state.focusedNodeId = null;
      for (const [key, edge] of Object.entries(state.graphEdges)) {
        if (edge.source === action.payload || edge.target === action.payload) delete state.graphEdges[key];
      }
    },
    addGraphEdge: (state, action: PayloadAction<IGraphEdge>) => {
      const edge = action.payload;
      if (state.graphNodes[edge.source] && state.graphNodes[edge.target]) state.graphEdges[edgeKey(edge)] = edge;
    },
    removeGraphEdge: (state, action: PayloadAction<IGraphEdge>) => {
      delete state.graphEdges[edgeKey(action.payload)];
    },
    reset: () => initialState,
  },
});

export const {
  setFocusedNodeId, removeFocusedNodeId, addGraphNode, updateGraphNode,
  removeGraphNode, addGraphEdge, removeGraphEdge, reset,
} = graphSlice.actions;

export const getFocusedNodeId = (state: RootState) => state.graph.focusedNodeId;
export const getFocusedSchema = (state: RootState) =>
  state.graph.focusedNodeId ? state.graph.graphNodes[state.graph.focusedNodeId] : undefined;
export const getGraph = (state: RootState) => state.graph;
export const graphReducer = graphSlice.reducer;

export function exportGraph(graph: GraphState, region: string): ExportGraph {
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
