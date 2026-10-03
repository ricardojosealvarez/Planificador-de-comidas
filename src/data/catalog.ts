import type { Catalog, MealType, Recipe, RecipeIngredient } from '../types';
import { parseCsv, type CsvRow } from './csv';
import { sampleCatalog } from './sampleCatalog';

const CATALOG_CACHE_KEY = 'meal-planner.catalog.v1';
const GOOGLE_SHEETS_API_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

export interface CatalogCsvTexts {
  readonly recipesText: string;
  readonly ingredientsText: string;
  readonly breakfastsText: string;
  readonly snacksText: string;
}

export interface CatalogMergeResult {
  readonly catalog: Catalog;
  readonly addedRecipes: readonly Recipe[];
  readonly addedIngredients: readonly RecipeIngredient[];
}

const RECIPE_EXPORT_HEADERS = ['id', 'name', 'category', 'meal_type', 'servings', 'notes'] as const;
const INGREDIENT_EXPORT_HEADERS = [
  'ingredient_id',
  'recipe_id',
  'recipe_name',
  'ingredient_name',
  'category',
  'quantity',
  'unit',
] as const;

export function exportCatalogToCsvTexts(catalog: Catalog): CatalogCsvTexts {
  const breakfastRecipes = catalog.recipes.filter((recipe) =>
    recipe.allowedMealTypes.includes('breakfast'),
  );
  const snackRecipes = catalog.recipes.filter(
    (recipe) =>
      !recipe.allowedMealTypes.includes('breakfast') &&
      recipe.allowedMealTypes.some((mealType) =>
        ['morningSnack', 'afternoonSnack'].includes(mealType),
      ),
  );
  const mainRecipes = catalog.recipes.filter(
    (recipe) => !breakfastRecipes.includes(recipe) && !snackRecipes.includes(recipe),
  );

  return {
    recipesText: buildRecipeCsvText(mainRecipes),
    ingredientsText: buildCsvText([
      INGREDIENT_EXPORT_HEADERS,
      ...catalog.ingredients.map((ingredient) => [
        ingredient.ingredientId,
        ingredient.recipeId,
        ingredient.recipeName,
        ingredient.ingredientName,
        ingredient.category,
        String(ingredient.quantity),
        ingredient.unit,
      ]),
    ]),
    breakfastsText: buildRecipeCsvText(breakfastRecipes),
    snacksText: buildRecipeCsvText(snackRecipes),
  };
}

export async function loadPublicCatalog(
  recipesCsvUrl: string,
  ingredientsCsvUrl: string,
): Promise<Catalog> {
  if (!recipesCsvUrl || !ingredientsCsvUrl) {
    return sampleCatalog;
  }

  try {
    const [recipesText, ingredientsText] = await Promise.all([
      fetchText(recipesCsvUrl),
      fetchText(ingredientsCsvUrl),
    ]);

    const catalog = normalizeCatalog({
      recipes: parseCsv(recipesText).map(mapRecipe),
      ingredients: parseCsv(ingredientsText).map(mapIngredient),
    });

    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog));
    return catalog;
  } catch (error) {
    const cachedCatalog = readCachedCatalog();

    if (cachedCatalog) {
      return cachedCatalog;
    }

    throw error;
  }
}

export function loadCatalogFromCsvTexts(
  recipesText: string,
  ingredientsText: string,
  extraRecipeTexts: readonly string[] = [],
): Catalog {
  return normalizeCatalog({
    recipes: [recipesText, ...extraRecipeTexts].flatMap((text) => parseCsv(text).map(mapRecipe)),
    ingredients: parseCsv(ingredientsText).map(mapIngredient),
  });
}

export function mergeCatalogPreservingExisting(
  existingCatalog: Catalog,
  incomingCatalog: Catalog,
): CatalogMergeResult {
  const knownRecipeIds = new Set(existingCatalog.recipes.map((recipe) => recipe.id));
  const addedRecipes: Recipe[] = [];

  for (const recipe of incomingCatalog.recipes) {
    if (knownRecipeIds.has(recipe.id)) {
      continue;
    }

    knownRecipeIds.add(recipe.id);
    addedRecipes.push(recipe);
  }

  const recipes = [...existingCatalog.recipes, ...addedRecipes];
  const recipeNamesById = new Map(recipes.map((recipe) => [recipe.id, recipe.name]));
  const knownIngredientKeys = new Set(existingCatalog.ingredients.map(getIngredientKey));
  const addedIngredients: RecipeIngredient[] = [];

  for (const ingredient of incomingCatalog.ingredients) {
    const recipeName = recipeNamesById.get(ingredient.recipeId);
    const ingredientKey = getIngredientKey(ingredient);

    if (!recipeName || knownIngredientKeys.has(ingredientKey)) {
      continue;
    }

    knownIngredientKeys.add(ingredientKey);
    addedIngredients.push({ ...ingredient, recipeName });
  }

  return {
    catalog: {
      recipes,
      ingredients: [...existingCatalog.ingredients, ...addedIngredients],
    },
    addedRecipes,
    addedIngredients,
  };
}

function getIngredientKey(ingredient: RecipeIngredient): string {
  return JSON.stringify([ingredient.recipeId, ingredient.ingredientId]);
}

export async function loadGoogleSheetsCatalog(
  accessToken: string,
  apiKey: string,
  recipesSheetUrl: string,
  ingredientsSheetUrl: string,
): Promise<Catalog> {
  if (!recipesSheetUrl || !ingredientsSheetUrl) {
    throw new Error('Faltan VITE_RECIPES_CSV_URL y VITE_INGREDIENTS_CSV_URL en GitHub Actions');
  }

  try {
    const recipesRef = parseGoogleSheetReference(recipesSheetUrl);
    const ingredientsRef = parseGoogleSheetReference(ingredientsSheetUrl);

    if (recipesRef.spreadsheetId !== ingredientsRef.spreadsheetId) {
      throw new Error('Las hojas de recetas e ingredientes deben pertenecer al mismo fichero');
    }

    const sheetNames = await loadSheetNamesByGid(accessToken, apiKey, recipesRef.spreadsheetId);
    const recipesSheetName = sheetNames.get(recipesRef.gid);
    const ingredientsSheetName = sheetNames.get(ingredientsRef.gid);

    if (!recipesSheetName || !ingredientsSheetName) {
      throw new Error('No se encontraron las pestañas del catálogo en Google Sheets');
    }

    const [recipesValues, ingredientsValues] = await Promise.all([
      loadSheetValues(accessToken, apiKey, recipesRef.spreadsheetId, recipesSheetName),
      loadSheetValues(accessToken, apiKey, ingredientsRef.spreadsheetId, ingredientsSheetName),
    ]);

    const catalog = normalizeCatalog({
      recipes: mapSheetRows(recipesValues).map(mapRecipe),
      ingredients: mapSheetRows(ingredientsValues).map(mapIngredient),
    });

    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog));
    return catalog;
  } catch (error) {
    const cachedCatalog = readCachedCatalog();

    if (cachedCatalog) {
      return cachedCatalog;
    }

    throw error;
  }
}

function buildRecipeCsvText(recipes: readonly Recipe[]): string {
  return buildCsvText([
    RECIPE_EXPORT_HEADERS,
    ...recipes.map((recipe) => [
      recipe.id,
      recipe.name,
      recipe.category,
      recipe.allowedMealTypes.map(formatMealType).join(', '),
      String(recipe.servings),
      recipe.notes ?? '',
    ]),
  ]);
}

function buildCsvText(rows: readonly (readonly string[])[]): string {
  return `${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

function escapeCsvCell(value: string): string {
  if (!/[",\n\r]/.test(value)) {
    return value;
  }

  return `"${value.replace(/"/g, '""')}"`;
}

function formatMealType(mealType: MealType): string {
  const labels: Record<MealType, string> = {
    breakfast: 'Desayuno',
    morningSnack: 'Aperitivo',
    lunch: 'Comida',
    afternoonSnack: 'Merienda',
    dinner: 'Cena',
  };

  return labels[mealType];
}

function fetchText(url: string): Promise<string> {
  return fetch(url).then((response) => {
    if (!response.ok) {
      throw new Error(`No se pudo cargar ${url}: ${response.status}`);
    }

    return response.text();
  });
}

async function loadSheetNamesByGid(
  accessToken: string,
  apiKey: string,
  spreadsheetId: string,
): Promise<Map<string, string>> {
  const response = await googleFetch<SpreadsheetMetadataResponse>(
    `${GOOGLE_SHEETS_API_BASE_URL}/${spreadsheetId}?fields=sheets.properties(sheetId,title)&key=${encodeURIComponent(apiKey)}`,
    accessToken,
  );

  return new Map(
    response.sheets.map((sheet) => [String(sheet.properties.sheetId), sheet.properties.title]),
  );
}

async function loadSheetValues(
  accessToken: string,
  apiKey: string,
  spreadsheetId: string,
  sheetName: string,
): Promise<string[][]> {
  const range = encodeURIComponent(`'${sheetName.replace(/'/g, "''")}'`);
  const response = await googleFetch<SheetValuesResponse>(
    `${GOOGLE_SHEETS_API_BASE_URL}/${spreadsheetId}/values/${range}?key=${encodeURIComponent(apiKey)}`,
    accessToken,
  );

  return response.values ?? [];
}

async function googleFetch<TResponse>(url: string, accessToken: string): Promise<TResponse> {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Google Sheets error ${response.status}: ${await response.text()}`);
  }

  return (await response.json()) as TResponse;
}

function parseGoogleSheetReference(url: string): GoogleSheetReference {
  const spreadsheetIdMatch = url.match(/\/spreadsheets\/d\/([^/]+)/);
  const gid = new URL(url).searchParams.get('gid');

  if (!spreadsheetIdMatch?.[1] || !gid) {
    throw new Error('La URL del catálogo debe ser una URL de Google Sheets con gid');
  }

  return {
    spreadsheetId: spreadsheetIdMatch[1],
    gid,
  };
}

function mapSheetRows(values: readonly (readonly string[])[]): CsvRow[] {
  const [headers, ...rows] = values;

  if (!headers) {
    return [];
  }

  const normalizedHeaders = headers.map(normalizeHeader);

  return rows
    .filter((row) => row.some((cell) => cell.trim().length > 0))
    .map((row) =>
      normalizedHeaders.reduce<CsvRow>((record, header, index) => {
        record[header] = row[index]?.trim() ?? '';
        return record;
      }, {}),
    );
}

function normalizeHeader(header: string): string {
  return header
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/(^_|_$)/g, '');
}

function mapRecipe(row: CsvRow): Recipe {
  return {
    id: readField(row, ['id', 'recipe_id', 'receta_id', 'id_receta', 'id_desayuno', 'id_snack']),
    name: readField(row, [
      'name',
      'nombre',
      'receta',
      'recipe_name',
      'nombre_receta',
      'plato_normalizado',
      'desayuno_normalizado',
      'snack_normalizado',
    ]),
    category: readOptionalField(row, ['category', 'categoria', 'tipo', 'tipo_consolidado']) ?? '',
    allowedMealTypes: parseAllowedMealTypes(
      readOptionalField(row, [
        'meal_type',
        'momento_comida',
        'momento',
        'franja',
        'tipo_consolidado',
        'id_desayuno',
        'id_snack',
      ]),
    ),
    servings: toPositiveNumber(readOptionalField(row, ['servings', 'raciones', 'porciones']), 1),
    notes: readOptionalField(row, [
      'notes',
      'notas',
      'observaciones',
      'observaciones_de_normalizacion',
    ]),
  };
}

function mapIngredient(row: CsvRow): RecipeIngredient {
  const ingredientName = readField(row, [
    'ingredient_name',
    'nombre_ingrediente',
    'ingrediente',
    'ingredient',
  ]);

  return {
    recipeId: readField(row, ['recipe_id', 'receta_id', 'id_receta']),
    recipeName:
      readOptionalField(row, ['recipe_name', 'nombre_receta', 'receta', 'plato_normalizado']) ?? '',
    ingredientId:
      readOptionalField(row, ['ingredient_id', 'ingrediente_id', 'id_ingrediente']) ??
      normalizeId(ingredientName),
    ingredientName,
    category: readOptionalField(row, ['category', 'categoria', 'tipo']) ?? 'Sin categoría',
    quantity: toPositiveNumber(
      readOptionalField(row, ['quantity', 'cantidad', 'cantidad_indicada']),
      0,
    ),
    unit: readOptionalField(row, ['unit', 'unidad']) ?? '',
  };
}

function readField(row: CsvRow, names: readonly string[]): string {
  const value = readOptionalField(row, names);

  if (!value) {
    throw new Error(`Falta columna requerida: ${names.join(' / ')}`);
  }

  return value;
}

function readOptionalField(row: CsvRow, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = row[name]?.trim();

    if (value) {
      return value;
    }
  }

  return undefined;
}

function toPositiveNumber(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const rangeMatch = value.match(/^\s*(\d+(?:[,.]\d+)?)\s*-\s*(\d+(?:[,.]\d+)?)/);

  if (rangeMatch) {
    const minValue = Number(rangeMatch[1].replace(',', '.'));
    const maxValue = Number(rangeMatch[2].replace(',', '.'));

    if (Number.isFinite(minValue) && Number.isFinite(maxValue)) {
      return (minValue + maxValue) / 2;
    }
  }

  const normalized = Number(value.replace(',', '.'));
  return Number.isFinite(normalized) && normalized >= 0 ? normalized : fallback;
}

function parseAllowedMealTypes(value: string | undefined): readonly MealType[] {
  if (!value) {
    return ['lunch', 'dinner'];
  }

  if (value.startsWith('DES_')) {
    return ['breakfast'];
  }

  if (value.startsWith('SNK_')) {
    return ['morningSnack', 'afternoonSnack'];
  }

  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const allowsBreakfast = /\b(desayuno|breakfast)\b/.test(normalized);
  const allowsMorningSnack = /\b(aperitivo|media manana|snack manana|morning snack)\b/.test(
    normalized,
  );
  const allowsLunch = /\b(almuerzo|comida|lunch)\b/.test(normalized);
  const allowsAfternoonSnack = /\b(merienda|snack tarde|afternoon snack)\b/.test(normalized);
  const allowsDinner = /\b(cena|dinner)\b/.test(normalized);
  const mealTypes: MealType[] = [];

  if (allowsBreakfast) {
    mealTypes.push('breakfast');
  }

  if (allowsMorningSnack) {
    mealTypes.push('morningSnack');
  }

  if (allowsLunch) {
    mealTypes.push('lunch');
  }

  if (allowsAfternoonSnack) {
    mealTypes.push('afternoonSnack');
  }

  if (allowsDinner) {
    mealTypes.push('dinner');
  }

  return mealTypes.length > 0 ? mealTypes : ['lunch', 'dinner'];
}

function normalizeId(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function readCachedCatalog(): Catalog | null {
  const rawCatalog = localStorage.getItem(CATALOG_CACHE_KEY);

  if (!rawCatalog) {
    return null;
  }

  try {
    return normalizeCatalog(JSON.parse(rawCatalog) as Catalog);
  } catch {
    localStorage.removeItem(CATALOG_CACHE_KEY);
    return null;
  }
}

function normalizeCatalog(catalog: Catalog): Catalog {
  return {
    recipes: catalog.recipes.map((recipe) => ({
      ...recipe,
      allowedMealTypes:
        recipe.allowedMealTypes && recipe.allowedMealTypes.length > 0
          ? recipe.allowedMealTypes
          : ['lunch', 'dinner'],
    })),
    ingredients: catalog.ingredients.map((ingredient) => ({
      ...ingredient,
      category: ingredient.category ?? '',
    })),
  };
}

interface GoogleSheetReference {
  readonly spreadsheetId: string;
  readonly gid: string;
}

interface SpreadsheetMetadataResponse {
  readonly sheets: readonly SpreadsheetSheet[];
}

interface SpreadsheetSheet {
  readonly properties: {
    readonly sheetId: number;
    readonly title: string;
  };
}

interface SheetValuesResponse {
  readonly values?: string[][];
}
