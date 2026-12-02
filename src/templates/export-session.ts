import type { Design } from '@/redux/designer/slice/graphSlice';
import type { Template } from './library';

// Keeps the working copy alive across client-side navigation to the export page.
export let exportSession: { template: Template; design: Design; name: string } | undefined;

export function stageExport(template: Template, design: Design, name: string) {
  exportSession = { template, design, name };
}

export function clearExport(id: string) {
  if (exportSession?.template.id === id) exportSession = undefined;
}

