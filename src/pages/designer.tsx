import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ReactFlowProvider } from 'reactflow';
import DrawerLeft from '@/components/Designer/DrawerLeft';
import Toolbar from '@/components/Designer/Toolbar';
import { chromeButton as button, chromePrimary as primary } from '@/components/Designer/chrome';
import Search from '@/components/Designer/Search';
import Accordian from '@/components/Designer/Accordian';
import Diagram from '@/components/Designer/Diagram';
import DrawerRight from '@/components/Designer/DrawerRight';
import Configuration from '@/components/Designer/Configuration';
import { useAppSelector, useAppStore } from '@/redux/hooks';
import { getGraph, loadDesign } from '@/redux/designer/slice/graphSlice';
import { captureDesign, readTemplate, sameDesign, updateTemplate } from '@/templates/library';
import type { Template, Version } from '@/templates/library';
import { clearExport, exportSession, stageExport } from '@/templates/export-session';

function DesignerSession({ id, revision }: { id: string; revision?: string }) {
  const store = useAppStore();
  const router = useRouter();
  const graph = useAppSelector(getGraph);
  const [opened, setOpened] = useState<{ template: Template; snapshot?: Version }>();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const [leaving, setLeaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = !!opened && !opened.snapshot
    && (name !== opened.template.name || !sameDesign(opened.template.draft, captureDesign(graph)));

  useEffect(() => {
    try {
      const saved = readTemplate(window.localStorage, id);
      const resumed = revision === undefined && exportSession?.template.id === id ? exportSession : undefined;
      const template = resumed?.template ?? saved;
      const snapshot = revision === undefined ? undefined : template.versions.find((entry) => String(entry.number) === revision);
      if (revision !== undefined && !snapshot) throw new Error('This saved version was not found.');
      store.dispatch(loadDesign(snapshot?.design ?? resumed?.design ?? template.draft));
      setName(resumed?.name ?? template.name);
      setOpened({ template, snapshot });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not open the template.');
    }
  }, [id, revision, store]);

  useEffect(() => {
    if (!dirty) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (leaving && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [leaving]);

  function save() {
    if (!opened || opened.snapshot) return false;
    try {
      const template = updateTemplate(window.localStorage, opened.template, captureDesign(store.getState().graph), {
        name, saveVersion: true,
      });
      clearExport(id);
      setName(template.name);
      setOpened({ template });
      setProblem('');
      return true;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not save locally.');
      return false;
    }
  }

  function leave() {
    clearExport(id);
    setLeaving(false);
    void router.push({ pathname: '/', query: { template: id } });
  }

  async function restore(snapshot: Version) {
    try {
      const latest = readTemplate(window.localStorage, id);
      const head = latest.versions[latest.versions.length - 1];
      if ((!head || !sameDesign(latest.draft, head.design))
          && !window.confirm('Replace the current draft with v' + snapshot.number + '? Saved versions will still be available.')) return;
      updateTemplate(window.localStorage, latest, snapshot.design);
      await router.push({ pathname: '/designer', query: { template: id } });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not restore the draft.');
    }
  }

  function exportDraft() {
    if (!opened || opened.snapshot) return;
    stageExport(opened.template, captureDesign(store.getState().graph), name);
    void router.push({ pathname: '/download', query: { template: id } });
  }

  if (!opened) return <main className="space-y-4 p-6 text-white">
    <Link href="/" className="underline">Back to library</Link>
    <p role={problem ? 'alert' : 'status'}>{problem || 'Opening template…'}</p>
  </main>;

  const { snapshot, template } = opened;
  const readOnly = snapshot !== undefined;
  return <div className="flex h-dvh w-full flex-col overflow-hidden bg-figmaBlack text-white">
    <ReactFlowProvider>
      <Toolbar templateId={id} title={name} onRename={readOnly ? undefined : setName}
        status={snapshot ? 'Read-only · v' + snapshot.number
          : dirty ? 'Unsaved changes' : template.versions.length ? 'v' + template.versions.length : ''}
        onLibrary={(event) => {
          if (dirty) {
            event.preventDefault();
            setLeaving(true);
          } else {
            clearExport(id);
          }
        }}
        actions={readOnly
          ? <button type="button" className={primary} onClick={() => void restore(snapshot)}>Restore to draft</button>
          : <>
            <button type="button" className={primary} onClick={save}>Save</button>
            <button type="button" className={button} onClick={exportDraft}>Export Terraform</button>
          </>} />
      {problem && <p className="border-b border-figmaBorder px-4 py-2 text-sm text-red-300" role="alert">{problem}</p>}
      {leaving && <dialog ref={dialog} aria-labelledby="leave-title"
        className="w-11/12 max-w-[26rem] rounded-lg border border-figmaBorder bg-figmaGrey p-5 text-white backdrop:bg-black/60"
        onCancel={(event) => { event.preventDefault(); setLeaving(false); }}>
        <h2 id="leave-title" className="font-semibold">Save changes before leaving?</h2>
        <p className="my-3 text-sm text-textGrey">Save creates a new version. Discard returns to the last saved design.</p>
        {problem && <p role="alert" className="mb-3 text-sm text-red-300">{problem}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus className={button} onClick={() => setLeaving(false)}>Cancel</button>
          <button type="button" className={button} onClick={leave}>Discard</button>
          <button type="button" className={primary} onClick={() => { if (save()) leave(); }}>Save</button>
        </div>
      </dialog>}
      <div className="flex min-h-0 w-full flex-1">
        {!readOnly && <DrawerLeft title="Find cloud services"><Search /><Accordian /></DrawerLeft>}
        <Diagram readOnly={readOnly} />
        <DrawerRight><Configuration readOnly={readOnly} /></DrawerRight>
      </div>
    </ReactFlowProvider>
  </div>;
}

export default function Designer() {
  const { isReady, query } = useRouter();
  if (!isReady) return <p role="status" className="p-6 text-white">Opening template…</p>;
  if (typeof query.template !== 'string' || (query.version !== undefined && typeof query.version !== 'string')) {
    return <main className="space-y-4 p-6 text-white">
      <Link href="/" className="underline">Back to library</Link>
      <p>Open or create a template in the library.</p>
    </main>;
  }
  return <DesignerSession key={JSON.stringify([query.template, query.version])} id={query.template} revision={query.version} />;
}
