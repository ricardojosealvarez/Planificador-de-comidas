import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';
import { buildPrintableHtml } from './printLayout';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('weekly plan print layouts', () => {
  it('keeps the current landscape format as the default and allows portrait selection', async () => {
    const { container } = render(createElement(App));

    await waitFor(() => expect(screen.getByText('Base de datos local lista')).toBeInTheDocument());

    const layoutSelect = screen.getByLabelText('Formato de página PDF');
    expect(layoutSelect).toHaveValue('landscape');

    fireEvent.change(layoutSelect, { target: { value: 'portrait' } });

    expect(layoutSelect).toHaveValue('portrait');
    const printArea = container.querySelector<HTMLElement>('.print-export--portrait');
    expect(printArea).not.toBeNull();
    expect(printArea).toHaveAttribute('data-print-layout', 'portrait');
    expect(printArea?.querySelector('.print-light-meals')?.textContent).toContain(
      'Desayuno · Media mañana · Merienda',
    );
    expect(
      Array.from(printArea?.querySelectorAll('.print-main-meals-table thead th') ?? []).map(
        (header) => header.textContent,
      ),
    ).toEqual(['Día', 'Almuerzo', 'Cena']);
    expect(printArea?.querySelectorAll('.print-main-meals-table tbody tr')).toHaveLength(7);
  });

  it('generates the selected A4 orientation and escapes the document title', () => {
    const portraitHtml = buildPrintableHtml(
      'Plan <vertical>',
      '<section class="print-export"></section>',
      'portrait',
    );
    const landscapeHtml = buildPrintableHtml(
      'Plan horizontal',
      '<section class="print-export"></section>',
      'landscape',
    );

    expect(portraitHtml).toContain('<title>Plan &lt;vertical&gt;</title>');
    expect(portraitHtml).toContain('size: A4 portrait');
    expect(landscapeHtml).toContain('size: A4 landscape');
  });
});
