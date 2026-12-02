import { IService } from "./models";
import type { ExportSettings } from "@/terraform/graph";

export type PayloadArgs = {};

export interface INodeId extends PayloadArgs {
  nodeId: string;
}

export interface IAddGraphNode extends PayloadArgs {
  nodeId: string;
  category: string;
  service: string;
  terraform?: ExportSettings;
}

export interface IUpdateGraphNode extends PayloadArgs {
  nodeId: string;
  updatedSchema: IService
}
