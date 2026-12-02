import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { exportGraph } from '@/redux/designer/slice/graphSlice';
import type { Design } from '@/redux/designer/slice/graphSlice';
import { readTemplate, sameDesign } from '@/templates/library';
import { exportSession } from '@/templates/export-session';

interface Diagnostic {
  message: string;
  nodeId?: string;
  edge?: string;
}

interface ExportResult {
  terraformConfig?: string;
  errors?: Diagnostic[];
  omitted?: Diagnostic[];
  included?: Diagnostic[];
}

export default function TerraformConfigPage() {
  const { isReady, query } = useRouter();
  const id = typeof query.template === 'string' ? query.template : undefined;
  const [opened, setOpened] = useState<{ id: string; design: Design }>();
  const [loadError, setLoadError] = useState('');
  const graph = opened?.id === id ? opened?.design : undefined;
  const [region, setRegion] = useState('us-east-2');
  const [submitted, setSubmitted] = useState({ region });
  const [result, setResult] = useState<ExportResult>();
  const [downloadURL, setDownloadURL] = useState<string>();

  useEffect(() => {
    if (!isReady) return;
    try {
      if (!id) throw new Error('Choose a template from the library before exporting.');
      const design = exportSession?.template.id === id ? exportSession.design : readTemplate(window.localStorage, id).draft;
      setOpened({ id, design });
      setLoadError('');
    } catch (error) {
      setOpened(undefined);
      setLoadError(error instanceof Error ? error.message : 'Could not read the template.');
    }
  }, [id, isReady]);

  useEffect(() => {
    const session = exportSession;
    if (!session || session.template.id !== id
      || (session.name === session.template.name && sameDesign(session.design, session.template.draft))) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [id]);

  useEffect(() => {
    if (!graph) return;
    const controller = new AbortController();
    setResult(undefined);
    void fetch('/api/terraform', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(exportGraph(graph, submitted.region)),
      signal: controller.signal,
    }).then(async (response) => {
      const data: ExportResult = await response.json();
      if (!controller.signal.aborted) setResult(response.ok || data.errors?.length ? data : {
        errors: [{ message: 'Terraform export failed' }],
      });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ errors: [{ message: 'Could not reach the Terraform exporter' }] });
    });
    return () => controller.abort();
  }, [graph, submitted]);

  useEffect(() => {
    if (!result?.terraformConfig) {
      setDownloadURL(undefined);
      return;
    }
    const url = URL.createObjectURL(new Blob([result.terraformConfig], { type: 'text/plain' }));
    setDownloadURL(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  function message(item: Diagnostic) {
    const node = item.nodeId ? graph?.graphNodes[item.nodeId] : undefined;
    return [node ? node.id + ' (' + item.nodeId!.slice(0, 8) + ')' : item.nodeId ?? item.edge, item.message]
      .filter(Boolean).join(' · ');
  }

  return (
    <main className="max-w-4xl mx-auto p-8 space-y-6 text-white font-customlight">
      <Link href={id ? { pathname: '/designer', query: { template: id } } : '/'} className="text-spurple underline">
        {id ? 'Back to designer' : 'Back to library'}
      </Link>
      <h1 className="font-custom text-4xl">Export Terraform</h1>
      {loadError && <p role="alert">{loadError}</p>}
      {graph && <form className="flex items-end gap-3" onSubmit={(event) => { event.preventDefault(); setSubmitted({ region: region.trim() }); }}>
        <label className="flex flex-col gap-1">
          AWS region
          <input required value={region} onChange={(event) => setRegion(event.target.value)}
            className="bg-blockgrey border border-bordergrey rounded p-2" />
        </label>
        <button className="bg-blockgrey border border-bordergrey rounded p-2" type="submit">Generate Terraform</button>
      </form>}
      {!loadError && (!graph || !result) && <p role="status">Generating Terraform…</p>}
      {!!result?.errors?.length && <section role="alert" className="text-red-300">
        <h2 className="font-bold">Resolve these issues before exporting</h2>
        <ul className="list-disc pl-5">{result.errors.map((item, index) => <li key={index}>{message(item)}</li>)}</ul>
      </section>}
      {!!result?.omitted?.length && <section>
        <h2 className="font-bold">Diagram-only nodes omitted</h2>
        <ul className="list-disc pl-5">{result.omitted.map((item, index) => <li key={index}>{message(item)}</li>)}</ul>
      </section>}
      {graph && result?.terraformConfig && downloadURL && region.trim() === submitted.region && <>
        <a href={downloadURL} download="main.tf" className="inline-block bg-stratusPurple rounded px-4 py-2">Download main.tf</a>
        <div>
          <h2 className="font-bold">Check the deployment from your project directory</h2>
          <p>Configure AWS credentials, then run <code>terraform init</code>, <code>terraform validate</code>, and <code>terraform plan</code>.</p>
        </div>
        {!!result.included?.length && <details>
          <summary>Exported nodes ({result.included.length})</summary>
          <ul className="list-disc pl-5">{result.included.map((item) => <li key={item.nodeId}>{message(item)}</li>)}</ul>
        </details>}
        <pre aria-label="Terraform preview" className="overflow-auto max-h-96 bg-blockgrey p-4 rounded text-sm">{result.terraformConfig}</pre>
      </>}
    </main>
  );
}
