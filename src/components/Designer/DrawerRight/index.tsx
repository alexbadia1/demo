import React, { ReactNode, useEffect, useState } from 'react';
import { ResizableBox } from 'react-resizable';
import { ChevronDoubleLeft, ChevronDoubleRight } from '../icons';
import { useAppDispatch, useAppSelector } from '@/redux/hooks';
import { setFocusedNodeId } from '@/redux/designer/slice/graphSlice';
import 'react-resizable/css/styles.css';

interface DrawerRightProps {
  children?: ReactNode;
}

function DrawerRight({ children = null }: DrawerRightProps) {
  const [isOpen, setExpanded] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const dispatch = useAppDispatch();
  const focusedEdge = useAppSelector((state) => state.graph.focusedEdgeKey);
  const focusedNode = useAppSelector((state) => state.graph.focusedNodeId);
  const justify = isOpen ? 'justify-end' : 'justify-around';

  useEffect(() => {
    if (focusedEdge) setExpanded(true);
  }, [focusedEdge]);

  useEffect(() => {
    const drawerRight = document.querySelector('.drawer-right');
    if (!drawerRight) {
      return;
    }
    const resizeHandle = drawerRight.querySelector('.react-resizable-handle-w');
    if (!resizeHandle) {
      return;
    }
    if (isDragging) {
      resizeHandle.classList.add('react-resizable-handle-w-dragging');
    } else {
      resizeHandle.classList.remove('react-resizable-handle-w-dragging');
    }
  }, [isDragging]);

  return (
    <ResizableBox
      className="drawer-right"
      width={isOpen ? 240 : 32}
      height={Infinity}
      minConstraints={[240, Infinity]}
      maxConstraints={[500, Infinity]}
      axis="x"
      resizeHandles={isOpen ? ['w'] : []}
      onResizeStart={() => setIsDragging(true)}
      onResizeStop={() => setIsDragging(false)}
    >
      <div className="h-full w-full flex flex-col bg-figmaGrey">
        <div className={`w-full flex flex-row ${justify}`}>
          <button
            type="button"
            onClick={() => {
              if (isOpen && focusedEdge && focusedNode) dispatch(setFocusedNodeId(focusedNode));
              setExpanded(!isOpen);
            }}
            className="p-1.5"
          >
            {isOpen ? <ChevronDoubleRight /> : <ChevronDoubleLeft />}
          </button>
          <div className="flex-1" />
        </div>
        <div className={`w-full flex flex-col flex-auto overflow-y-auto ${isOpen ? '' : 'hidden'}`}>
          {children}
        </div>
      </div>
    </ResizableBox>
  );
}

export default DrawerRight;
