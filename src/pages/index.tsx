import { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { HomeIcon } from '@/components/Designer/icons';
import { chromeButton as button, chromeHeader, chromePrimary as primary, chromeTitle } from '@/components/Designer/chrome';
import { AWS_TEMPLATES } from '@/templates/aws';
import { createTemplate, deleteTemplate, listTemplates, starterDesign } from '@/templates/library';
import { clearExport } from '@/templates/export-session';
import type { Template } from '@/templates/library';
import type { Design } from '@/redux/designer/slice/graphSlice';

const libraryRow = 'flex min-h-9 items-center rounded-md border border-figmaBorder px-3 py-2 text-sm leading-5 hover:bg-figmaGrey';
const templateGrid = 'grid grid-cols-[repeat(auto-fill,minmax(min(12rem,100%),1fr))] gap-3';
const templateCard = 'flex h-48 w-full flex-col items-start rounded-lg border bg-figmaGrey p-3 text-left text-sm leading-5 hover:border-textGrey';
const versionTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Preview({ design }: { design: Design }) {
  const viewport = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ width: 176, height: 96 });
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const ids = Object.keys(design.graphNodes);
  const points = ids.map((id, i) => design.positions[id] ?? { x: i * 65, y: 0 });
  const bounds = points.reduce((box, { x, y }) => ({
    left: Math.min(box.left, x), right: Math.max(box.right, x),
    top: Math.min(box.top, y), bottom: Math.max(box.bottom, y),
  }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  const padding = 14;
  const scale = width > 0 || height > 0 ? Math.min(
    width > 0 ? Math.max(0, size.width - padding * 2) / width : Infinity,
    height > 0 ? Math.max(0, size.height - padding * 2) / height : Infinity,
  ) : 1;
  const layout = new Map(ids.map((id, i) => [id, {
    x: (size.width - width * scale) / 2 + (points[i].x - bounds.left) * scale,
    y: (size.height - height * scale) / 2 + (points[i].y - bounds.top) * scale,
  }]));
  return <span ref={viewport} className="relative mb-2 block h-24 w-full shrink-0 overflow-hidden">
    {!ids.length && <span className="grid h-full place-items-center text-xs text-textGrey">Blank canvas</span>}
    {Object.values(design.graphEdges).map((edge) => {
      const start = layout.get(edge.source);
      const end = layout.get(edge.target);
      if (!start || !end) return null;
      const x = end.x - start.x;
      const y = end.y - start.y;
      return <span key={JSON.stringify([edge.source, edge.target])} className="absolute h-px origin-left bg-stratusPurple"
        style={{ left: start.x, top: start.y, width: Math.hypot(x, y), transform: 'rotate(' + Math.atan2(y, x) + 'rad)' }} />;
    })}
    {ids.map((id) => {
      const point = layout.get(id)!;
      const node = design.graphNodes[id];
      return <span key={id} className="absolute grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-sm border border-stratusPurple bg-figmaGrey"
        style={{ left: point.x, top: point.y }}>
        <Image unoptimized src={'/svg/aws/' + encodeURIComponent(node.category) + '/' + encodeURIComponent(node.catalogKey ?? node.id) + '.svg'}
          width={13} height={13} alt="" />
      </span>;
    })}
  </span>;
}

export default function Library() {
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[]>([]);
  const starters = useMemo(() => Object.entries(AWS_TEMPLATES).map(([id, template]) => ({
    id, template, design: starterDesign(template),
  })), []);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const section = router.query.section === 'starters' ? 'starters' : 'mine';
  const selected = templates.find(({ id }) => id === router.query.template) ?? templates[0];

  useEffect(() => {
    const refresh = () => {
      try {
        const result = listTemplates(window.localStorage);
        setTemplates(result.templates);
        setProblem(result.unreadable ? 'Some saved templates could not be read.' : '');
      } catch {
        setProblem('Browser storage is unavailable.');
      } finally {
        setReady(true);
      }
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  async function create(starter?: keyof typeof AWS_TEMPLATES) {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      const preset = starter === undefined ? undefined : AWS_TEMPLATES[starter];
      const template = createTemplate(window.localStorage, preset?.name ?? name, preset && starterDesign(preset));
      setTemplates((current) => [template, ...current]);
      setName('');
      setCreating(false);
      await router.push({ pathname: '/designer', query: { template: template.id } });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not create the template.');
    } finally {
      setBusy(false);
    }
  }

  function remove(template: Template) {
    if (!window.confirm('Delete "' + template.name + '" and all its saved versions?')) return;
    try {
      deleteTemplate(window.localStorage, template);
      clearExport(template.id);
      setTemplates((current) => current.filter(({ id }) => id !== template.id));
      setProblem('');
      if (router.query.template === template.id) {
        void router.replace('/', undefined, { shallow: true });
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not delete the template.');
    }
  }

  return <main className="min-h-screen bg-figmaBlack text-white">
    <header className={'flex flex-wrap items-center justify-between gap-3 ' + chromeHeader}>
      <div className="flex min-h-9 items-center gap-2"><HomeIcon /><h1 className={chromeTitle}>Template library</h1></div>
    </header>
    {creating && <form className="flex flex-wrap items-end gap-3 border-b border-figmaBorder p-4"
      onSubmit={(event) => { event.preventDefault(); void create(); }}>
      <label className="grid gap-1 text-sm">Template name
        <input autoFocus required maxLength={80} value={name} onChange={(event) => setName(event.target.value)}
          className="h-9 rounded-md border border-figmaBorder bg-figmaGrey px-3" />
      </label>
      <button className={primary} disabled={busy}>Create draft</button>
      <button type="button" className={button} onClick={() => setCreating(false)}>Cancel</button>
    </form>}
    {problem && <p role="alert" className="px-5 py-3 text-sm text-red-300">{problem}</p>}
    <div className="grid min-h-[32rem] md:grid-cols-[11rem_minmax(0,1fr)_16rem]">
      <nav aria-label="Library sections" className="flex flex-wrap gap-2 border-figmaBorder p-4 md:flex-col md:border-r">
        <Link className={libraryRow} aria-current={section === 'mine' ? 'page' : undefined}
          href={{ pathname: '/', query: selected ? { template: selected.id } : {} }}>My Templates</Link>
        <Link className={libraryRow} aria-current={section === 'starters' ? 'page' : undefined}
          href={{ pathname: '/', query: { section: 'starters', ...(selected ? { template: selected.id } : {}) } }}>Starter Templates</Link>
      </nav>
      <section className="min-w-0 p-4">
        <h2 className={'mb-4 ' + chromeTitle}>{section === 'mine' ? 'My Templates' : 'Starter Templates'}</h2>
        {section === 'mine' && !ready && <p role="status" className="mb-3 text-sm">Loading local templates…</p>}
        <ul className={templateGrid}>
          <li>
            <button type="button"
              className="flex h-48 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-textGrey text-sm font-medium hover:border-stratusPurple hover:bg-figmaGrey disabled:opacity-60"
              disabled={busy || creating} onClick={() => setCreating(true)}>
              <span aria-hidden="true" className="text-3xl font-normal leading-none text-stratusPurple">+</span>
              New template
            </button>
          </li>
          {section === 'mine'
            ? templates.map((template) => <li key={template.id}>
                <Link href={{ pathname: '/', query: { template: template.id } }}
                  aria-current={selected?.id === template.id ? 'true' : undefined}
                  className={templateCard + (selected?.id === template.id ? ' border-stratusPurple' : ' border-figmaBorder')}>
                  <Preview design={template.draft} />
                  <p className="w-full truncate font-medium" title={template.name}>{template.name}</p>
                </Link>
              </li>)
            : starters.map(({ id, template, design }) => <li key={id}>
            <button type="button" className={templateCard + ' border-figmaBorder disabled:opacity-60'}
              disabled={busy} onClick={() => void create(id)}>
              <Preview design={design} />
              <span className="block w-full truncate font-medium" title={template.name}>{template.name}</span>
              <span className="mt-1 line-clamp-2 text-xs leading-4 text-textGrey" title={template.description}>{template.description}</span>
            </button>
          </li>)}
        </ul>
      </section>
      {section === 'mine' && selected && <aside aria-label="Selected template" className="min-w-0 space-y-3 border-figmaBorder p-4 md:border-l">
        <h2 className={'break-words ' + chromeTitle}>{selected.name}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Link className={primary} href={{ pathname: '/designer', query: { template: selected.id } }}>Open draft</Link>
          <button type="button" className={button + ' text-red-300'} onClick={() => remove(selected)}>Delete</button>
        </div>
        <h3 className="text-sm font-medium">Version history</h3>
        {selected.versions.length === 0 && <p className="text-sm text-textGrey">No saved versions yet.</p>}
        <ol className="space-y-2">
          {[...selected.versions].reverse().map((version) => <li key={version.number}>
            <Link className={libraryRow + ' flex-wrap gap-x-1 break-words'}
              href={{ pathname: '/designer', query: { template: selected.id, version: version.number } }}>
              <span className="font-medium">v{version.number}</span>
              {Number.isFinite(Date.parse(version.savedAt)) && <>
                <span aria-hidden="true">·</span><time className="text-xs leading-4 text-textGrey" dateTime={version.savedAt}>{versionTime.format(new Date(version.savedAt))}</time>
              </>}
            </Link>
          </li>)}
        </ol>
      </aside>}
    </div>
  </main>;
}
