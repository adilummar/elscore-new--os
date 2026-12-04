'use client';

import * as React from 'react';
import { Printer } from 'lucide-react';

import { Button } from '@/components/ui/Button';

export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
      Print
    </Button>
  );
}
