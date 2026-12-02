import { XYPosition } from "reactflow";
import type { ExportSettings, GraphEdge } from '@/terraform/graph';

export interface ISchemaTemplates {
  [key: string]: ICategory;
}

export interface ICategory {
  [key: string]: IService;
}

export interface IService {
  catalogKey?: string;
  terraform?: ExportSettings;
  id: string;
  category: string;
  description: string;
  deploy: {
    [key: string]: any;
  };
  cost: {
    [key: string]: any;
  };
  enabled: boolean;
  config: {
    [key: string]: any;
  };
  neighbors: Array<string>;
}

export enum NodeType {
  ICON = 'iconNode',
  TEXT = 'textNode',
}

export interface IGraphNode {
  id: string;
  type: NodeType;
  position: XYPosition;
  data: IGraphNodeData;
}

export interface IGraphNodeData {
  label: string;
  category: string;
  service: string;
}

export interface IGraphDragData {
  type: NodeType;
  category: string;
  service: string;
}

export type IGraphEdge = GraphEdge;
