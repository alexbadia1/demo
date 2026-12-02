import dynamic from 'next/dynamic';
import { useAppSelector } from '@/redux/hooks';
import { getFocusedNodeId, getFocusedSchema } from '@/redux/designer/slice/graphSlice';

const TerraformSettings = dynamic(() => import('./Terraform'), {
  loading: () => <p className="p-3 text-sm">Loading Terraform fields…</p>,
});

export default function Configuration({ readOnly = false }: { readOnly?: boolean }) {
  const nodeId = useAppSelector(getFocusedNodeId);
  const node = useAppSelector(getFocusedSchema);
  if (!nodeId || !node) return null;

  return <div className="flex h-full w-full flex-col">
    <header className="border-b border-figmaBorder p-3">
      <h2 className="text-sm text-stratusPurple">{node.id}</h2>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto">
      <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
        <TerraformSettings key={nodeId} nodeId={nodeId} node={node} />
      </fieldset>
    </div>
  </div>;
}
