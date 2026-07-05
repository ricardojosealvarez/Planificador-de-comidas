import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyPlan, setSlotRecipe } from '../domain/planner';
import { createLocalStore } from './localStore';
import { sampleCatalog } from './sampleCatalog';

vi.mock('@tauri-apps/plugin-sql', () => ({
  default: {
    load: vi.fn(),
  },
}));

describe('createLocalStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('seeds the local web store with the sample catalog', async () => {
    const store = createLocalStore();

    await expect(store.loadCatalog()).resolves.toEqual(sampleCatalog);
  });

  it('persists weekly plans in the local web store', async () => {
    const store = createLocalStore();
    const plan = setSlotRecipe(createEmptyPlan('2026-06-22'), '2026-06-22', 'lunch', 'recipe-1');

    await store.savePlan(plan);

    await expect(store.loadPlan('2026-06-22')).resolves.toEqual(plan);
  });

  it('deletes weekly plans from the local web store', async () => {
    const store = createLocalStore();
    const plan = createEmptyPlan('2026-06-22');

    await store.savePlan(plan);
    await store.deletePlan(plan.weekStart);

    await expect(store.loadPlan(plan.weekStart)).resolves.toBeNull();
  });

  it('deletes weekly templates from the local web store', async () => {
    const store = createLocalStore();
    const firstPlan = createEmptyPlan('2026-06-22', 'Ana Perez');
    const secondPlan = createEmptyPlan('2026-06-22', 'Luis Perez');

    await store.savePlan(firstPlan);
    await store.savePlan(secondPlan);
    await store.deletePlanTemplate(firstPlan.id);

    await expect(store.loadPlanTemplate(firstPlan.id)).resolves.toBeNull();
    await expect(store.loadPlanTemplate(secondPlan.id)).resolves.toEqual(secondPlan);
    await expect(store.listPlanTemplates()).resolves.toEqual([
      {
        id: secondPlan.id,
        weekStart: secondPlan.weekStart,
        personName: secondPlan.personName,
        updatedAt: secondPlan.updatedAt,
      },
    ]);
  });
});
