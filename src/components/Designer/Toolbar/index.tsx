import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { ChevronDownIcon, HomeIcon, ZoomOut, ZoomIn, FitView } from '../icons';
import { useOnViewportChange, useReactFlow } from 'reactflow';
import { getZoomLevel, setZoomLevel } from '@/redux/designer/slice/viewportSlice';
import { useAppDispatch, useAppSelector } from '@/redux/hooks';
import { chromeControl, chromeHeader, chromeTitle } from '../chrome';

const control = chromeControl + ' hover:bg-figmaBlack';
const iconControl = 'grid size-9 shrink-0 place-items-center rounded-md hover:bg-figmaBlack focus-visible:outline focus-visible:outline-2 focus-visible:outline-stratusPurple';

function TemplateTitle({ title, onRename }: { title: string; onRename?: (name: string) => void }) {
  const [edit, setEdit] = useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  const optionsId = useId();
  const options = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!menuOpen) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !options.current?.contains(event.target)) setMenuOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menuOpen]);

  return <div className="order-first col-span-2 flex min-w-0 justify-center text-center md:order-none md:col-span-1">
    <div className={'relative min-w-0 ' + (onRename ? 'max-w-[85%]' : 'max-w-full')}>
      <h1 className={chromeTitle}>
      {!onRename || edit === undefined
        ? <span className="flex min-h-9 items-center break-words px-3">{title}</span>
        : <input autoFocus aria-label="Template title" maxLength={80} value={edit}
          className="h-9 w-full rounded-md border border-figmaBorder bg-figmaBlack px-3 text-center"
          onFocus={(event) => event.target.select()}
          onChange={(event) => setEdit(event.target.value)}
          onBlur={(event) => {
            const name = event.target.value.trim();
            if (!cancelled.current && name) onRename(name);
            cancelled.current = false;
            setEdit(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.preventDefault();
            cancelled.current = event.key === 'Escape';
            event.currentTarget.blur();
          }} />}
      </h1>
      {onRename && edit === undefined && <div ref={options} className="absolute left-full top-1/2 z-10 -translate-y-1/2 text-left"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !menuOpen) return;
          event.preventDefault();
          setMenuOpen(false);
          toggle.current?.focus();
        }}>
        <button ref={toggle} type="button" aria-label="Template options" aria-expanded={menuOpen} aria-controls={optionsId}
          className={iconControl} onClick={() => setMenuOpen((open) => !open)}>
          <ChevronDownIcon />
        </button>
        <div id={optionsId} hidden={!menuOpen}
          className="absolute right-0 top-full mt-1 min-w-32 rounded-md border border-figmaBorder bg-figmaGrey p-1 shadow-lg">
          <button type="button" className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-figmaBlack"
            onClick={() => { setMenuOpen(false); setEdit(title); }}>Rename</button>
        </div>
      </div>}
    </div>
  </div>;
}

export default function Toolbar({ templateId, title, status, actions, onLibrary, onRename }: {
  templateId: string;
  title: string;
  status: string;
  actions: ReactNode;
  onLibrary: (event: MouseEvent<HTMLAnchorElement>) => void;
  onRename?: (name: string) => void;
}) {
  const dispatch = useAppDispatch();
  const zoomLevel = useAppSelector(getZoomLevel);
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  useOnViewportChange({ onChange: ({ zoom }) => dispatch(setZoomLevel(zoom)) });

  return <header className={'relative z-10 grid grid-cols-2 items-center gap-2 md:grid-cols-3 ' + chromeHeader}>
    <div className="flex flex-wrap items-center gap-2">
      <Link className={control + ' gap-2'} onClick={onLibrary}
        href={{ pathname: '/', query: { template: templateId } }}>
        <HomeIcon /> Library
      </Link>
      <div className="flex max-w-full flex-wrap items-center gap-1 border-l border-figmaBorder pl-2">
        <button className={iconControl} type="button" aria-label="Fit view" onClick={() => void fitView()}><FitView /></button>
        <button className={iconControl} type="button" aria-label="Zoom out" onClick={() => void zoomOut()}><ZoomOut /></button>
        <span className="w-12 text-center text-xs leading-4 tabular-nums">{Math.round(zoomLevel * 100)}%</span>
        <button className={iconControl} type="button" aria-label="Zoom in" onClick={() => void zoomIn()}><ZoomIn /></button>
      </div>
    </div>
    <TemplateTitle title={title} onRename={onRename} />
    <div className="flex flex-wrap items-center justify-end gap-2">
      {status && <span className="text-xs text-textGrey" role="status">{status}</span>}
      {actions}
    </div>
  </header>;
}
