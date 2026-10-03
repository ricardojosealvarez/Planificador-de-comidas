import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyPlan, setSlotRecipe } from '../domain/planner';
import type { Catalog } from '../types';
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

  it('preserves recipes, ingredients and all person templates when reopening the web store', async () => {
    const store = createLocalStore();
    const catalog = {
      recipes: [{ ...sampleCatalog.recipes[0], name: 'Mi receta personalizada' }],
      ingredients: sampleCatalog.ingredients.filter(
        (ingredient) => ingredient.recipeId === sampleCatalog.recipes[0].id,
      ),
    };
    const firstPlan = createEmptyPlan('2026-06-22', 'Ana Perez');
    const secondPlan = createEmptyPlan('2026-06-22', 'Luis Perez');
    await store.saveCatalog(catalog);
    await store.savePlan(firstPlan);
    await store.savePlan(secondPlan);

    const reopenedStore = createLocalStore();

    await expect(reopenedStore.loadCatalog()).resolves.toEqual(catalog);
    await expect(reopenedStore.loadPlanTemplate(firstPlan.id)).resolves.toEqual(firstPlan);
    await expect(reopenedStore.loadPlanTemplate(secondPlan.id)).resolves.toEqual(secondPlan);
    await expect(reopenedStore.listPlanTemplates()).resolves.toHaveLength(2);
  });

  it('preserves an intentionally empty catalog when reopening the web store', async () => {
    await createLocalStore().saveCatalog({ recipes: [], ingredients: [] });

    await expect(createLocalStore().loadCatalog()).resolves.toEqual({
      recipes: [],
      ingredients: [],
    });
  });

  it('imports only new catalog entries and is idempotent', async () => {
    const store = createLocalStore();
    const existingCatalog: Catalog = {
      recipes: [
        {
          id: 'REC_001',
          name: 'Receta editada localmente',
          category: 'Personal',
          allowedMealTypes: ['dinner'],
          servings: 3,
        },
        {
          id: 'custom-1',
          name: 'Receta manual',
          category: 'Personal',
          allowedMealTypes: ['lunch'],
          servings: 1,
        },
      ],
      ingredients: [
        {
          recipeId: 'REC_001',
          recipeName: 'Receta editada localmente',
          ingredientId: 'ING_001',
          ingredientName: 'Ingrediente editado',
          category: 'Personal',
          quantity: 7,
          unit: 'ud',
        },
      ],
    };
    const importedCatalog: Catalog = {
      recipes: [
        {
          id: 'REC_001',
          name: 'Versión antigua del CSV',
          category: 'Antigua',
          allowedMealTypes: ['breakfast'],
          servings: 1,
        },
        {
          id: 'REC_002',
          name: 'Receta nueva',
          category: 'Nueva',
          allowedMealTypes: ['lunch'],
          servings: 2,
        },
      ],
      ingredients: [
        {
          recipeId: 'REC_001',
          recipeName: 'Versión antigua del CSV',
          ingredientId: 'ING_001',
          ingredientName: 'Versión antigua',
          category: 'Antigua',
          quantity: 1,
          unit: 'g',
        },
        {
          recipeId: 'REC_002',
          recipeName: 'Receta nueva',
          ingredientId: 'ING_002',
          ingredientName: 'Ingrediente nuevo',
          category: 'Nueva',
          quantity: 2,
          unit: 'g',
        },
      ],
    };
    await store.saveCatalog(existingCatalog);

    const firstImport = await store.addCatalogEntries(importedCatalog);
    const secondImport = await store.addCatalogEntries(importedCatalog);

    expect(firstImport.addedRecipes).toHaveLength(1);
    expect(firstImport.addedIngredients).toHaveLength(1);
    expect(secondImport.addedRecipes).toHaveLength(0);
    expect(secondImport.addedIngredients).toHaveLength(0);
    await expect(createLocalStore().loadCatalog()).resolves.toEqual(firstImport.catalog);
    expect(firstImport.catalog.recipes[0]).toEqual(existingCatalog.recipes[0]);
    expect(firstImport.catalog.recipes[1]).toEqual(existingCatalog.recipes[1]);
    expect(firstImport.catalog.ingredients[0]).toEqual(existingCatalog.ingredients[0]);
  });

  it.each(['invalid JSON', '{}', '[{"weekStart":"2026-06-22"}]'])(
    'preserves unreadable templates and blocks overwriting them: %s',
    async (rawTemplates) => {
      const key = 'meal-planner.local.templates.v1';
      const planKey = 'meal-planner.local.plan.2026-06-22';
      const savedPlan = JSON.stringify(createEmptyPlan('2026-06-22', 'Ana Perez'));
      localStorage.setItem(key, rawTemplates);
      localStorage.setItem(planKey, savedPlan);
      const store = createLocalStore();

      await expect(store.listPlanTemplates()).rejects.toThrow('Los datos se han conservado');
      await expect(store.savePlan(createEmptyPlan('2026-06-22'))).rejects.toThrow(
        'Los datos se han conservado',
      );
      await expect(store.deletePlanTemplate('missing')).rejects.toThrow(
        'Los datos se han conservado',
      );
      expect(localStorage.getItem(key)).toBe(rawTemplates);
      expect(localStorage.getItem(planKey)).toBe(savedPlan);
    },
  );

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
