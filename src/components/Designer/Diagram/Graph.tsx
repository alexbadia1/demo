import React, { useCallback, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  Connection,
  ConnectionMode,
  Edge,
  MarkerType,
  NodeChange,
  ReactFlowInstance,
  SelectionMode,
  addEdge,
  useEdgesState,
  useNodesState,
} from 'reactflow';
import { v4 as uuidv4 } from 'uuid';
import {
  IGraphDragData,
  IGraphNode,
  IGraphNodeData,
  NodeType,
} from '@/redux/designer/models';
import { useAppDispatch, useAppSelector } from '@/redux/hooks';
import {
  addGraphEdge,
  addGraphNode,
  getFocusedNodeId,
  getGraph,
  removeFocusedNodeId,
  removeGraphEdge,
  removeGraphNode,
  setFocusedNodeId,
  setPositions,
} from '@/redux/designer/slice/graphSlice';
import { IconNode } from './Node';

import 'reactflow/dist/style.css';

interface IGraphProps {
  initialNodes: Array<IGraphNode>;
  initialEdges: Edge[];
  readOnly: boolean;
}

function Graph({ initialNodes, initialEdges, readOnly }: IGraphProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // Reactflow hooks
  const reactFlowWrapper = useRef(null);
  const [reactFlowInstance, setReactFlowInstance] =
    useState<ReactFlowInstance | null>(null);

  // Redux hooks
  const dispatch = useAppDispatch();
  const focusedNodeId = useAppSelector(getFocusedNodeId);
  const graphEdges = useAppSelector(getGraph).graphEdges;
  const displayedEdges = edges.map((edge) => {
    const relationship = graphEdges[JSON.stringify([edge.source, edge.target])]?.relationship;
    if (!relationship || relationship === 'visual') return edge;
    const field = relationship.includes(':') ? relationship.split(':').at(-1) : undefined;
    const label = field ? field.replace(/_/g, ' ') : relationship.replace(/-/g, ' ');
    return { ...edge, label };
  });

  //
  // DOM Event Handlers
  //

  const onDragOver = useCallback((event: any) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    if (readOnly) return;

    let dragData: IGraphDragData | undefined;

    try {
      dragData = JSON.parse(
        event.dataTransfer.getData('application/reactflow')
      );
    } catch (e) {
      // Unknown service, ignore
      return;
    }

    if (!dragData) {
      return;
    }

    // Hack to place the service close to where it was dropped
    const position = reactFlowInstance?.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });

    if (!position) {
      return;
    }

    const newNode: IGraphNode = {
      id: uuidv4(),
      type: dragData.type,
      position,
      data: {
        label: dragData.service,
        category: dragData.category,
        service: dragData.service,
      } as IGraphNodeData,
    };

    dispatch(
      addGraphNode({
        nodeId: newNode.id,
        category: newNode.data.category,
        service: newNode.data.service,
        position,
      })
    );

    if (!focusedNodeId && newNode.type === NodeType.ICON) {
      dispatch(setFocusedNodeId(newNode.id));
    }

    setNodes((current) => [...current, newNode]);
  };

  //
  // Reactflow: Node Event Callbacks
  //

  const onNodesDelete = (deleted: Array<{ id: string }>) => {
    if (readOnly) return;
    if (focusedNodeId) {
      deleted.find((node) => {
        if (node.id === focusedNodeId) {
          dispatch(removeFocusedNodeId());
        }
      });
    }
    for (const node of deleted) {
      dispatch(removeGraphNode(node.id));
    }
  };

  //
  // Reactflow: Edge Event Callbacks
  //

  const onConnect = (connection: Connection) => {
    if (readOnly || !connection.source || !connection.target) return;
    if (edges.some((edge) => edge.source === connection.source && edge.target === connection.target)) return;
    setEdges((eds) => addEdge(connection, eds));
    if (connection.target) dispatch(setFocusedNodeId(connection.target));
    dispatch(
      addGraphEdge({
        source: connection.source as string,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
      })
    );
  };

  const onEdgesDelete = (deleted: Edge[]) => {
    if (readOnly) return;
    for (const edge of deleted) {
      dispatch(
        removeGraphEdge({
          source: edge.source as string,
          target: edge.target as string,
        })
      );
    }
  };

  function updateNodes(changes: NodeChange[]) {
    if (readOnly) {
      onNodesChange(changes.filter((change) => change.type === 'select' || change.type === 'dimensions'));
      return;
    }
    onNodesChange(changes);
    const positions = changes.flatMap((change) =>
      change.type === 'position' && change.position && !change.dragging ? [[change.id, change.position] as const] : []);
    if (positions.length) dispatch(setPositions(Object.fromEntries(positions)));
  }

  const nodeTypes = useMemo(() => ({ iconNode: IconNode }), []);

  return (
    <div className="dndflow flex flex-row h-full w-full">
      <div className="reactflow-wrapper h-full w-full" ref={reactFlowWrapper}>
        <ReactFlow
          nodes={nodes}
          edges={displayedEdges}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
          onNodesChange={updateNodes}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onInit={setReactFlowInstance}
          onNodesDelete={onNodesDelete}
          onEdgesDelete={onEdgesDelete}
          onNodeDragStop={(_, node, dragged) => {
            if (!readOnly) dispatch(setPositions(Object.fromEntries([...dragged, node].map(({ id, position }) => [id, position]))));
          }}
          onSelectionDragStop={(_, dragged) => {
            if (!readOnly) dispatch(setPositions(Object.fromEntries(dragged.map(({ id, position }) => [id, position]))));
          }}
          nodeTypes={nodeTypes}
          defaultEdgeOptions={{
            type: 'step',
            animated: true,
            markerEnd: {
              type: MarkerType.ArrowClosed,
            },
          }}
          connectionMode={ConnectionMode.Loose}
          fitView
          panOnScroll
          selectionOnDrag
          panOnDrag={[1, 2]}
          selectionMode={SelectionMode.Partial}
          onDrop={onDrop}
          onDragOver={onDragOver}
          style={{ backgroundColor: '#1e1e1e' }}
        />
      </div>
    </div>
  );
}

export default Graph;
