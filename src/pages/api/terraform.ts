import type { NextApiRequest, NextApiResponse } from 'next';
import { compileGraph, parseGraph } from '@/terraform/compiler';

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ errors: [{ message: 'Use POST to export Terraform' }] });
  }

  try {
    const result = compileGraph(parseGraph(req.body));
    return res.status(result.errors.length ? 422 : 200).json(result);
  } catch (error) {
    return res.status(400).json({
      errors: [{ message: error instanceof Error ? error.message : 'Invalid export graph' }],
    });
  }
}
