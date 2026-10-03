// @vitest-environment node
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync as SqliteDatabase, SQLInputValue } from 'node:sqlite';
import Database from '@tauri-apps/plugin-sql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import tauriConfig from '../../src-tauri/tauri.conf.json';
import { createEmptyPlan, setSlotRecipe } from '../domain/planner';
import { createLocalStore } from './localStore';
import { sampleCatalog } from './sampleCatalog';

vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: vi.fn() } }));

const { DatabaseSync } = createRequire(import.meta.url)(
  'node:sqlite',
) as typeof import('node:sqlite');
const databaseUrl = 'sqlite:meal-planner.db';
const nativeSource = readFileSync('src-tauri/src/lib.rs', 'utf8').replace(/\r\n/g, '\n');
const migrations = Array.from(
  nativeSource.matchAll(/version: (\d+),\s+description: "[^"]+",\s+sql: "([\s\S]*?)",\s+kind:/g),
  ([, version, sql]) => ({ version: Number(version), sql }),
);

function bindParameters(values: unknown[] = []): Record<string, SQLInputValue> {
  return Object.fromEntries(
    values.map((value, index) => {
      if (value !== null && typeof value !== 'string' && typeof value !== 'number') {
        throw new Error('Unsupported SQLite parameter');
      }
      return [`$${index + 1}`, value];
    }),
  );
}

describe('desktop update compatibility', () => {
  it('keeps the existing data location and installer identity independent of the version', () => {
    expect(tauriConfig.identifier).toBe('com.ricardo.planificadorcomidas');
    expect(tauriConfig.productName).toBe('Planificador de comidas');
    expect(tauriConfig.plugins.sql.preload).toEqual([databaseUrl]);
    expect(nativeSource).toContain(`.add_migrations("${databaseUrl}", migrations)`);
    expect(tauriConfig.version).toBe('../package.json');
    expect(tauriConfig.bundle.windows.nsis.installMode).toBe('currentUser');
    expect(tauriConfig.bundle.windows.wix.upgradeCode).toBe('214fb332-ff67-5661-8ef8-83922ed48190');
  });

  it('keeps published migrations unchanged so SQLx can reopen existing databases', () => {
    const publishedChecksums = [
      'caa9df8ef00a339d31b7cdf752f28c59c306ef016ad195480dbc8cf1fad75d2e',
      '3c14c2ac1fd6bcb4387dad5fe0ef39b4de076b928b3d051ce4edd97d2547ca4e',
    ];

    for (const [index, checksum] of publishedChecksums.entries()) {
      const migration = migrations.find(({ version }) => version === index + 1);
      expect(migration).toBeDefined();
      expect(createHash('sha256').update(migration!.sql).digest('hex')).toBe(checksum);
    }
  });
});

describe('desktop data preservation', () => {
  let directory: string;
  let sqlite: SqliteDatabase;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'meal-planner-upgrade-'));
    sqlite = new DatabaseSync(join(directory, 'meal-planner.db'));
    for (const migration of migrations.filter(({ version }) => version <= 2)) {
      sqlite.exec(migration.sql);
    }

    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    vi.mocked(Database.load)
      .mockReset()
      .mockImplementation(async (path) => {
        expect(path).toBe(databaseUrl);
        return {
          path,
          async execute(query, values) {
            const result = sqlite.prepare(query).run(bindParameters(values));
            return {
              rowsAffected: Number(result.changes),
              lastInsertId: Number(result.lastInsertRowid),
            };
          },
          async select<T>(query: string, values?: unknown[]): Promise<T> {
            return sqlite.prepare(query).all(bindParameters(values)) as T;
          },
          async close() {
            return true;
          },
        };
      });
  });

  afterEach(() => {
    sqlite.close();
    rmSync(directory, { recursive: true, force: true });
    vi.unstubAllGlobals();
  });

  it('retains custom recipes, ingredients and multiple profiles after reopening and applying new migrations', async () => {
    const originalStore = createLocalStore();
    const recipe = {
      ...sampleCatalog.recipes[0],
      name: 'Receta de la familia',
      notes: 'Conservar',
    };
    const catalog = {
      recipes: [recipe],
      ingredients: [
        {
          recipeId: recipe.id,
          recipeName: recipe.name,
          ingredientId: 'custom-ingredient',
          ingredientName: 'Ingrediente personalizado',
          category: 'Verdura',
          quantity: 125,
          unit: 'g',
        },
      ],
    };
    const plans = ['Ana Perez', 'Luis Perez'].map((name) =>
      setSlotRecipe(createEmptyPlan('2026-06-22', name), '2026-06-22', 'lunch', recipe.id),
    );
    await originalStore.saveCatalog(catalog);
    for (const plan of plans) {
      await originalStore.savePlan(plan);
    }

    sqlite.close();
    sqlite = new DatabaseSync(join(directory, 'meal-planner.db'));
    for (const migration of migrations.filter(({ version }) => version > 2)) {
      sqlite.exec(migration.sql);
    }
    const updatedStore = createLocalStore();

    await expect(updatedStore.loadCatalog()).resolves.toEqual(catalog);
    await expect(updatedStore.loadPlan(plans[1].weekStart)).resolves.toEqual(plans[1]);
    await expect(updatedStore.listPlanTemplates()).resolves.toHaveLength(2);
    for (const plan of plans) {
      await expect(updatedStore.loadPlanTemplate(plan.id)).resolves.toEqual(plan);
      expect(
        sqlite.prepare('SELECT plan_json FROM weekly_plan_templates WHERE id = ?').get(plan.id)
          ?.plan_json,
      ).toBe(JSON.stringify(plan));
    }
    expect(sqlite.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
  });

  it('adds CSV catalog rows without updating existing SQLite rows', async () => {
    const store = createLocalStore();
    const existingRecipe = {
      ...sampleCatalog.recipes[0],
      name: 'Receta editada en la aplicación',
      category: 'Personal',
      servings: 8,
    };
    const existingIngredient = {
      recipeId: existingRecipe.id,
      recipeName: existingRecipe.name,
      ingredientId: 'ING_EXISTING',
      ingredientName: 'Ingrediente editado',
      category: 'Personal',
      quantity: 500,
      unit: 'g',
    };
    await store.saveCatalog({
      recipes: [existingRecipe],
      ingredients: [existingIngredient],
    });
    const importedCatalog = {
      recipes: [
        { ...existingRecipe, name: 'Versión antigua del CSV', servings: 1 },
        {
          id: 'REC_NEW',
          name: 'Receta nueva',
          category: 'Nueva',
          allowedMealTypes: ['lunch'] as const,
          servings: 2,
        },
      ],
      ingredients: [
        { ...existingIngredient, ingredientName: 'Versión antigua', quantity: 1 },
        {
          recipeId: existingRecipe.id,
          recipeName: 'Versión antigua del CSV',
          ingredientId: 'ING_NEW_EXISTING_RECIPE',
          ingredientName: 'Ingrediente nuevo',
          category: 'Nueva',
          quantity: 2,
          unit: 'ud',
        },
        {
          recipeId: 'REC_NEW',
          recipeName: 'Receta nueva',
          ingredientId: 'ING_NEW_RECIPE',
          ingredientName: 'Otro ingrediente nuevo',
          category: 'Nueva',
          quantity: 3,
          unit: 'g',
        },
      ],
    };

    const firstImport = await store.addCatalogEntries(importedCatalog);
    const secondImport = await store.addCatalogEntries(importedCatalog);
    const persistedCatalog = await store.loadCatalog();

    expect(firstImport.addedRecipes).toHaveLength(1);
    expect(firstImport.addedIngredients).toHaveLength(2);
    expect(secondImport.addedRecipes).toHaveLength(0);
    expect(secondImport.addedIngredients).toHaveLength(0);
    expect(persistedCatalog.recipes.find((recipe) => recipe.id === existingRecipe.id)).toEqual(
      existingRecipe,
    );
    expect(
      persistedCatalog.ingredients.find(
        (ingredient) => ingredient.ingredientId === existingIngredient.ingredientId,
      ),
    ).toEqual(existingIngredient);
    expect(
      persistedCatalog.ingredients.find(
        (ingredient) => ingredient.ingredientId === 'ING_NEW_EXISTING_RECIPE',
      )?.recipeName,
    ).toBe(existingRecipe.name);
    expect(persistedCatalog.recipes).toHaveLength(2);
    expect(persistedCatalog.ingredients).toHaveLength(3);
    expect(sqlite.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
  });

  it('does not fall back to empty web storage when the desktop database cannot open', async () => {
    const webStorage = { getItem: vi.fn(), setItem: vi.fn() };
    vi.stubGlobal('localStorage', webStorage);
    vi.mocked(Database.load).mockRejectedValue(new Error('Database unavailable'));

    await expect(createLocalStore().loadCatalog()).rejects.toThrow('Database unavailable');
    expect(webStorage.getItem).not.toHaveBeenCalled();
    expect(webStorage.setItem).not.toHaveBeenCalled();
  });
});
