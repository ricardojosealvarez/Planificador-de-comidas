import Database from '@tauri-apps/plugin-sql';
import { deserializePlan, serializePlan } from '../domain/planner';
import type {
  Catalog,
  MealType,
  PlanSummary,
  Recipe,
  RecipeIngredient,
  WeeklyPlan,
} from '../types';
import { mergeCatalogPreservingExisting, type CatalogMergeResult } from './catalog';
import { sampleCatalog } from './sampleCatalog';

const DB_URL = 'sqlite:meal-planner.db';
const WEB_CATALOG_KEY = 'meal-planner.local.catalog.v1';
const WEB_PLAN_PREFIX = 'meal-planner.local.plan.';
const WEB_TEMPLATE_KEY = 'meal-planner.local.templates.v1';

declare global {
  interface Window {
    readonly __TAURI_INTERNALS__?: unknown;
  }
}

export interface LocalStore {
  readonly loadCatalog: () => Promise<Catalog>;
  readonly saveCatalog: (catalog: Catalog) => Promise<void>;
  readonly addCatalogEntries: (catalog: Catalog) => Promise<CatalogMergeResult>;
  readonly loadPlan: (weekStart: string) => Promise<WeeklyPlan | null>;
  readonly loadPlanTemplate: (id: string) => Promise<WeeklyPlan | null>;
  readonly listPlanTemplates: () => Promise<readonly PlanSummary[]>;
  readonly savePlan: (plan: WeeklyPlan) => Promise<void>;
  readonly deletePlan: (weekStart: string) => Promise<void>;
  readonly deletePlanTemplate: (id: string) => Promise<void>;
}

export function createLocalStore(): LocalStore {
  return isTauriRuntime() ? createSqliteStore() : createWebStore();
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

function createSqliteStore(): LocalStore {
  let databasePromise: Promise<Database> | null = null;

  async function getDatabase(): Promise<Database> {
    databasePromise ??= Database.load(DB_URL);
    return databasePromise;
  }

  return {
    async loadCatalog() {
      const db = await getDatabase();
      await seedCatalogIfEmpty(db);
      return readSqliteCatalog(db);
    },
    async saveCatalog(catalog) {
      const db = await getDatabase();
      const recipeIds = new Set(catalog.recipes.map((recipe) => recipe.id));
      const validIngredients = catalog.ingredients.filter((ingredient) =>
        recipeIds.has(ingredient.recipeId),
      );

      await db.execute('DELETE FROM recipe_ingredients');
      await db.execute('DELETE FROM recipes');

      for (const recipe of catalog.recipes) {
        await db.execute(
          'INSERT OR REPLACE INTO recipes (id, name, category, allowed_meal_types, servings, notes) VALUES ($1, $2, $3, $4, $5, $6)',
          [
            recipe.id,
            recipe.name,
            recipe.category,
            JSON.stringify(recipe.allowedMealTypes),
            recipe.servings,
            recipe.notes ?? null,
          ],
        );
      }

      for (const ingredient of validIngredients) {
        await db.execute(
          'INSERT OR REPLACE INTO recipe_ingredients (recipe_id, ingredient_id, recipe_name, ingredient_name, category, quantity, unit) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [
            ingredient.recipeId,
            ingredient.ingredientId,
            ingredient.recipeName,
            ingredient.ingredientName,
            ingredient.category,
            ingredient.quantity,
            ingredient.unit,
          ],
        );
      }
    },
    async addCatalogEntries(catalog) {
      const db = await getDatabase();
      await seedCatalogIfEmpty(db);
      const mergeResult = mergeCatalogPreservingExisting(await readSqliteCatalog(db), catalog);

      for (const recipe of mergeResult.addedRecipes) {
        await db.execute(
          'INSERT OR IGNORE INTO recipes (id, name, category, allowed_meal_types, servings, notes) VALUES ($1, $2, $3, $4, $5, $6)',
          [
            recipe.id,
            recipe.name,
            recipe.category,
            JSON.stringify(recipe.allowedMealTypes),
            recipe.servings,
            recipe.notes ?? null,
          ],
        );
      }

      for (const ingredient of mergeResult.addedIngredients) {
        await db.execute(
          `INSERT OR IGNORE INTO recipe_ingredients
             (recipe_id, ingredient_id, recipe_name, ingredient_name, category, quantity, unit)
           SELECT $1, $2, $3, $4, $5, $6, $7
           WHERE EXISTS (SELECT 1 FROM recipes WHERE id = $1)
             AND NOT EXISTS (
               SELECT 1 FROM recipe_ingredients WHERE recipe_id = $1 AND ingredient_id = $2
             )`,
          [
            ingredient.recipeId,
            ingredient.ingredientId,
            ingredient.recipeName,
            ingredient.ingredientName,
            ingredient.category,
            ingredient.quantity,
            ingredient.unit,
          ],
        );
      }

      return mergeResult;
    },
    async loadPlan(weekStart) {
      const db = await getDatabase();
      const rows = await db.select<PlanRow[]>(
        'SELECT plan_json FROM weekly_plans WHERE week_start = $1 LIMIT 1',
        [weekStart],
      );
      const rawPlan = rows[0]?.plan_json;

      return rawPlan ? deserializePlan(rawPlan) : null;
    },
    async loadPlanTemplate(id) {
      const db = await getDatabase();
      const rows = await db.select<TemplatePlanRow[]>(
        'SELECT plan_json FROM weekly_plan_templates WHERE id = $1 LIMIT 1',
        [id],
      );
      const rawPlan = rows[0]?.plan_json;

      return rawPlan ? deserializePlan(rawPlan) : null;
    },
    async listPlanTemplates() {
      const db = await getDatabase();
      const rows = await db.select<TemplateSummaryRow[]>(
        'SELECT id, week_start, person_name, updated_at FROM weekly_plan_templates ORDER BY updated_at DESC',
      );

      return rows.map((row) => ({
        id: row.id,
        weekStart: row.week_start,
        personName: row.person_name,
        updatedAt: row.updated_at,
      }));
    },
    async savePlan(plan) {
      const db = await getDatabase();

      await db.execute(
        `INSERT INTO weekly_plans (week_start, plan_json, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT(week_start) DO UPDATE SET plan_json = excluded.plan_json, updated_at = excluded.updated_at`,
        [plan.weekStart, serializePlan(plan), plan.updatedAt],
      );
      await db.execute(
        `INSERT INTO weekly_plan_templates (id, week_start, person_name, plan_json, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT(id) DO UPDATE SET week_start = excluded.week_start, person_name = excluded.person_name, plan_json = excluded.plan_json, updated_at = excluded.updated_at`,
        [plan.id, plan.weekStart, plan.personName, serializePlan(plan), plan.updatedAt],
      );
    },
    async deletePlan(weekStart) {
      const db = await getDatabase();
      await db.execute('DELETE FROM weekly_plans WHERE week_start = $1', [weekStart]);
    },
    async deletePlanTemplate(id) {
      const db = await getDatabase();
      await db.execute('DELETE FROM weekly_plan_templates WHERE id = $1', [id]);
    },
  };
}

function createWebStore(): LocalStore {
  return {
    async loadCatalog() {
      return readWebCatalog();
    },
    async saveCatalog(catalog) {
      localStorage.setItem(WEB_CATALOG_KEY, JSON.stringify(catalog));
    },
    async addCatalogEntries(catalog) {
      const mergeResult = mergeCatalogPreservingExisting(readWebCatalog(), catalog);
      localStorage.setItem(WEB_CATALOG_KEY, JSON.stringify(mergeResult.catalog));
      return mergeResult;
    },
    async loadPlan(weekStart) {
      const rawPlan = localStorage.getItem(`${WEB_PLAN_PREFIX}${weekStart}`);
      return rawPlan ? deserializePlan(rawPlan) : null;
    },
    async loadPlanTemplate(id) {
      const templates = readWebTemplates();
      return templates.find((template) => template.id === id) ?? null;
    },
    async listPlanTemplates() {
      return readWebTemplates()
        .map<PlanSummary>((template) => ({
          id: template.id,
          weekStart: template.weekStart,
          personName: template.personName,
          updatedAt: template.updatedAt,
        }))
        .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
    },
    async savePlan(plan) {
      const templates = readWebTemplates().filter((template) => template.id !== plan.id);
      localStorage.setItem(`${WEB_PLAN_PREFIX}${plan.weekStart}`, serializePlan(plan));
      localStorage.setItem(WEB_TEMPLATE_KEY, JSON.stringify([plan, ...templates]));
    },
    async deletePlan(weekStart) {
      localStorage.removeItem(`${WEB_PLAN_PREFIX}${weekStart}`);
    },
    async deletePlanTemplate(id) {
      const templates = readWebTemplates().filter((template) => template.id !== id);
      localStorage.setItem(WEB_TEMPLATE_KEY, JSON.stringify(templates));
    },
  };
}

function readWebCatalog(): Catalog {
  const rawCatalog = localStorage.getItem(WEB_CATALOG_KEY);

  if (!rawCatalog) {
    localStorage.setItem(WEB_CATALOG_KEY, JSON.stringify(sampleCatalog));
    return sampleCatalog;
  }

  return JSON.parse(rawCatalog) as Catalog;
}

function readWebTemplates(): WeeklyPlan[] {
  const rawTemplates = localStorage.getItem(WEB_TEMPLATE_KEY);

  if (!rawTemplates) {
    return [];
  }

  try {
    return (JSON.parse(rawTemplates) as WeeklyPlan[]).map((template) =>
      deserializePlan(serializePlan(template)),
    );
  } catch {
    throw new Error('No se pudieron leer las plantillas guardadas. Los datos se han conservado.');
  }
}

async function seedCatalogIfEmpty(db: Database): Promise<void> {
  const rows = await db.select<CountRow[]>('SELECT COUNT(*) AS total FROM recipes');

  if ((rows[0]?.total ?? 0) > 0) {
    return;
  }

  const store = createSqliteSeeder(db);
  await store.saveCatalog(sampleCatalog);
}

async function readSqliteCatalog(db: Database): Promise<Catalog> {
  const [recipes, ingredients] = await Promise.all([
    db.select<RecipeRow[]>('SELECT * FROM recipes ORDER BY name'),
    db.select<IngredientRow[]>('SELECT * FROM recipe_ingredients ORDER BY ingredient_name'),
  ]);

  return {
    recipes: recipes.map(mapRecipeRow),
    ingredients: ingredients.map(mapIngredientRow),
  };
}

function createSqliteSeeder(db: Database): Pick<LocalStore, 'saveCatalog'> {
  return {
    async saveCatalog(catalog) {
      for (const recipe of catalog.recipes) {
        await db.execute(
          'INSERT INTO recipes (id, name, category, allowed_meal_types, servings, notes) VALUES ($1, $2, $3, $4, $5, $6)',
          [
            recipe.id,
            recipe.name,
            recipe.category,
            JSON.stringify(recipe.allowedMealTypes),
            recipe.servings,
            recipe.notes ?? null,
          ],
        );
      }

      for (const ingredient of catalog.ingredients) {
        await db.execute(
          'INSERT INTO recipe_ingredients (recipe_id, ingredient_id, recipe_name, ingredient_name, category, quantity, unit) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [
            ingredient.recipeId,
            ingredient.ingredientId,
            ingredient.recipeName,
            ingredient.ingredientName,
            ingredient.category,
            ingredient.quantity,
            ingredient.unit,
          ],
        );
      }
    },
  };
}

function mapRecipeRow(row: RecipeRow): Recipe {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    allowedMealTypes: parseMealTypes(row.allowed_meal_types),
    servings: row.servings,
    notes: row.notes ?? undefined,
  };
}

function mapIngredientRow(row: IngredientRow): RecipeIngredient {
  return {
    recipeId: row.recipe_id,
    recipeName: row.recipe_name,
    ingredientId: row.ingredient_id,
    ingredientName: row.ingredient_name,
    category: row.category,
    quantity: row.quantity,
    unit: row.unit,
  };
}

function parseMealTypes(value: string): readonly MealType[] {
  const parsedValue = JSON.parse(value) as unknown;

  if (!Array.isArray(parsedValue)) {
    return [];
  }

  return parsedValue.filter((mealType): mealType is MealType =>
    ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack', 'dinner'].includes(String(mealType)),
  );
}

interface RecipeRow {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly allowed_meal_types: string;
  readonly servings: number;
  readonly notes: string | null;
}

interface IngredientRow {
  readonly recipe_id: string;
  readonly ingredient_id: string;
  readonly recipe_name: string;
  readonly ingredient_name: string;
  readonly category: string;
  readonly quantity: number;
  readonly unit: string;
}

interface PlanRow {
  readonly plan_json: string;
}

interface TemplatePlanRow {
  readonly plan_json: string;
}

interface TemplateSummaryRow {
  readonly id: string;
  readonly week_start: string;
  readonly person_name: string;
  readonly updated_at: string;
}

interface CountRow {
  readonly total: number;
}
