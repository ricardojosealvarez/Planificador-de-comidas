import { describe, expect, it, vi } from 'vitest';
import type { Catalog } from '../types';
import {
  exportCatalogToCsvTexts,
  loadCatalogFromCsvTexts,
  loadGoogleSheetsCatalog,
  loadPublicCatalog,
  mergeCatalogPreservingExisting,
} from './catalog';

describe('loadCatalogFromCsvTexts', () => {
  it('normaliza CSV locales de recetas e ingredientes', () => {
    const catalog = loadCatalogFromCsvTexts(
      'ID receta,Plato normalizado,Tipo,Momento comida\nREC_001,Lentejas estofadas,Legumbre,Almuerzo',
      'ID ingrediente,ID receta,Plato normalizado,Ingrediente,Categoría,Cantidad indicada,Unidad\nING_0001,REC_001,Lentejas estofadas,Lentejas,Legumbre,125-150,g',
    );

    expect(catalog).toEqual({
      recipes: [
        {
          id: 'REC_001',
          name: 'Lentejas estofadas',
          category: 'Legumbre',
          allowedMealTypes: ['lunch'],
          servings: 1,
          notes: undefined,
        },
      ],
      ingredients: [
        {
          recipeId: 'REC_001',
          recipeName: 'Lentejas estofadas',
          ingredientId: 'ING_0001',
          ingredientName: 'Lentejas',
          category: 'Legumbre',
          quantity: 137.5,
          unit: 'g',
        },
      ],
    });
  });

  it('incorpora CSV adicionales de desayunos y snacks', () => {
    const catalog = loadCatalogFromCsvTexts(
      'ID receta,Plato normalizado,Tipo,Momento comida\nREC_001,Lentejas estofadas,Legumbre,Almuerzo',
      'ID ingrediente,ID receta,Plato normalizado,Ingrediente,Categoría,Cantidad indicada,Unidad\nING_0001,REC_001,Lentejas estofadas,Lentejas,Legumbre,125,g',
      [
        'ID desayuno,Desayuno normalizado,Componentes principales,Nº apariciones,Dietas origen,Días / patrón origen,Textos originales agrupados,Observaciones de normalización\nDES_001,Tostada con aceite,Pan,1,Dieta_01,Lunes,Pan,Aceite',
        'ID snack,Snack normalizado,Tipo consolidado,Apariciones Aperitivo / Snack I,Apariciones Merienda / Snack II,Apariciones totales,Dietas origen,Variantes detectadas,Días / patrón origen,Observaciones de normalización\nSNK_001,Frutos secos,Aperitivo,1,0,1,Dieta_01,Frutos secos,Lunes,',
      ],
    );

    expect(catalog.recipes.map((recipe) => recipe.id)).toEqual(['REC_001', 'DES_001', 'SNK_001']);
    expect(catalog.recipes[1]?.allowedMealTypes).toEqual(['breakfast']);
    expect(catalog.recipes[2]?.allowedMealTypes).toEqual(['morningSnack']);
  });
});

describe('mergeCatalogPreservingExisting', () => {
  it('conserva datos editados y añade solo IDs nuevos', () => {
    const existingCatalog: Catalog = {
      recipes: [
        {
          id: 'REC_001',
          name: 'Lentejas editadas en local',
          category: 'Receta familiar',
          allowedMealTypes: ['lunch'],
          servings: 4,
          notes: 'Conservar esta versión',
        },
        {
          id: 'custom-1',
          name: 'Receta creada manualmente',
          category: 'Personal',
          allowedMealTypes: ['dinner'],
          servings: 2,
        },
      ],
      ingredients: [
        {
          recipeId: 'REC_001',
          recipeName: 'Lentejas editadas en local',
          ingredientId: 'ING_001',
          ingredientName: 'Lentejas modificadas',
          category: 'Legumbre',
          quantity: 250,
          unit: 'g',
        },
      ],
    };
    const incomingCatalog: Catalog = {
      recipes: [
        {
          id: 'REC_001',
          name: 'Lentejas originales del CSV',
          category: 'Original',
          allowedMealTypes: ['dinner'],
          servings: 1,
        },
        {
          id: 'REC_002',
          name: 'Receta nueva',
          category: 'Nueva',
          allowedMealTypes: ['lunch', 'dinner'],
          servings: 2,
        },
        {
          id: 'REC_002',
          name: 'Duplicado dentro del CSV',
          category: 'Duplicada',
          allowedMealTypes: ['breakfast'],
          servings: 1,
        },
      ],
      ingredients: [
        {
          recipeId: 'REC_001',
          recipeName: 'Lentejas originales del CSV',
          ingredientId: 'ING_001',
          ingredientName: 'Lentejas antiguas',
          category: 'Original',
          quantity: 100,
          unit: 'g',
        },
        {
          recipeId: 'REC_001',
          recipeName: 'Lentejas originales del CSV',
          ingredientId: 'ING_002',
          ingredientName: 'Zanahoria',
          category: 'Verdura',
          quantity: 1,
          unit: 'ud',
        },
        {
          recipeId: 'REC_002',
          recipeName: 'Receta nueva',
          ingredientId: 'ING_003',
          ingredientName: 'Ingrediente nuevo',
          category: 'Otros',
          quantity: 2,
          unit: 'ud',
        },
        {
          recipeId: 'REC_002',
          recipeName: 'Receta nueva',
          ingredientId: 'ING_003',
          ingredientName: 'Duplicado',
          category: 'Otros',
          quantity: 99,
          unit: 'kg',
        },
        {
          recipeId: 'REC_INEXISTENTE',
          recipeName: 'Sin receta',
          ingredientId: 'ING_004',
          ingredientName: 'Huérfano',
          category: 'Otros',
          quantity: 1,
          unit: 'ud',
        },
      ],
    };

    const result = mergeCatalogPreservingExisting(existingCatalog, incomingCatalog);

    expect(result.addedRecipes.map((recipe) => recipe.id)).toEqual(['REC_002']);
    expect(result.addedIngredients.map((ingredient) => ingredient.ingredientId)).toEqual([
      'ING_002',
      'ING_003',
    ]);
    expect(result.catalog.recipes.slice(0, 2)).toEqual(existingCatalog.recipes);
    expect(result.catalog.ingredients[0]).toEqual(existingCatalog.ingredients[0]);
    expect(result.catalog.ingredients[1]?.recipeName).toBe('Lentejas editadas en local');
    expect(result.catalog.recipes).toHaveLength(3);
    expect(result.catalog.ingredients).toHaveLength(3);
  });
});

describe('exportCatalogToCsvTexts', () => {
  it('exporta recetas, ingredientes, desayunos y snacks como CSV reimportable', () => {
    const { recipesText, ingredientsText, breakfastsText, snacksText } = exportCatalogToCsvTexts({
      recipes: [
        {
          id: 'REC_001',
          name: 'Lentejas, verduras y arroz',
          category: 'Legumbre',
          allowedMealTypes: ['lunch', 'dinner'],
          servings: 2,
          notes: 'Sin sal',
        },
        {
          id: 'DES_001',
          name: 'Tostada con tomate',
          category: 'Desayuno',
          allowedMealTypes: ['breakfast'],
          servings: 1,
        },
        {
          id: 'SNK_001',
          name: 'Yogur con nueces',
          category: 'Snack',
          allowedMealTypes: ['morningSnack', 'afternoonSnack'],
          servings: 1,
        },
      ],
      ingredients: [
        {
          ingredientId: 'ING_001',
          recipeId: 'REC_001',
          recipeName: 'Lentejas, verduras y arroz',
          ingredientName: 'Lentejas',
          category: 'Legumbre',
          quantity: 125,
          unit: 'g',
        },
      ],
    });

    expect(recipesText).toContain('"Lentejas, verduras y arroz"');
    expect(recipesText).not.toContain('DES_001');
    expect(recipesText).not.toContain('SNK_001');
    expect(ingredientsText).toContain('"Lentejas, verduras y arroz"');
    expect(breakfastsText).toContain('DES_001');
    expect(snacksText).toContain('SNK_001');

    const catalog = loadCatalogFromCsvTexts(recipesText, ingredientsText, [
      breakfastsText,
      snacksText,
    ]);

    expect(catalog.recipes[0]).toMatchObject({
      id: 'REC_001',
      name: 'Lentejas, verduras y arroz',
      allowedMealTypes: ['lunch', 'dinner'],
      servings: 2,
      notes: 'Sin sal',
    });
    expect(catalog.recipes[1]).toMatchObject({
      id: 'DES_001',
      allowedMealTypes: ['breakfast'],
    });
    expect(catalog.recipes[2]).toMatchObject({
      id: 'SNK_001',
      allowedMealTypes: ['morningSnack', 'afternoonSnack'],
    });
    expect(catalog.ingredients[0]).toMatchObject({
      ingredientId: 'ING_001',
      recipeId: 'REC_001',
      ingredientName: 'Lentejas',
      quantity: 125,
      unit: 'g',
    });
  });
});

describe('loadPublicCatalog', () => {
  it('mapea las cabeceras reales del Google Sheet maestro', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          textResponse(
            'ID receta,Plato normalizado,Tipo,Nº apariciones,Variantes origen,Necesita revisión,Motivo revisión,Observaciones,Momento comida\nREC_001,Lentejas estofadas,Legumbre,1,,,,,Almuerzo',
          ),
        )
        .mockResolvedValueOnce(
          textResponse(
            'ID ingrediente,ID receta,Plato normalizado,Ingrediente,Categoría,Cantidad indicada,Unidad,Origen ingrediente,Confianza,Notas\nING_0001,REC_001,Lentejas estofadas,Lentejas,Legumbre,125-150,g,Literal,Alta,',
          ),
        ),
    );

    const catalog = await loadPublicCatalog(
      'https://example.com/recetas.csv',
      'https://example.com/ingredientes.csv',
    );

    expect(catalog.recipes[0]).toMatchObject({
      id: 'REC_001',
      name: 'Lentejas estofadas',
      category: 'Legumbre',
      allowedMealTypes: ['lunch'],
    });
    expect(catalog.ingredients[0]).toMatchObject({
      ingredientId: 'ING_0001',
      recipeId: 'REC_001',
      ingredientName: 'Lentejas',
      category: 'Legumbre',
      quantity: 137.5,
      unit: 'g',
    });
  });
});

describe('loadGoogleSheetsCatalog', () => {
  it('falla si faltan URLs del catálogo privado', async () => {
    await expect(loadGoogleSheetsCatalog('token', 'api-key', '', '')).rejects.toThrow(
      'Faltan VITE_RECIPES_CSV_URL y VITE_INGREDIENTS_CSV_URL',
    );
  });

  it('carga el catálogo desde pestañas privadas de Google Sheets', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          sheets: [
            { properties: { sheetId: 2030871257, title: 'RECETAS' } },
            { properties: { sheetId: 1180992792, title: 'INGREDIENTES' } },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          values: [
            [
              'ID receta',
              'Plato normalizado',
              'Tipo',
              'Nº apariciones',
              'Variantes origen',
              'Necesita revisión',
              'Motivo revisión',
              'Observaciones',
              'Momento comida',
            ],
            ['REC_001', 'Lentejas estofadas', 'Legumbre', '1', '', '', '', '', 'Almuerzo'],
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          values: [
            [
              'ID ingrediente',
              'ID receta',
              'Plato normalizado',
              'Ingrediente',
              'Categoría',
              'Cantidad indicada',
              'Unidad',
              'Origen ingrediente',
              'Confianza',
              'Notas',
            ],
            [
              'ING_0001',
              'REC_001',
              'Lentejas estofadas',
              'Lentejas',
              'Legumbre',
              '125-150',
              'g',
              'Literal',
              'Alta',
              '',
            ],
          ],
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const catalog = await loadGoogleSheetsCatalog(
      'token',
      'api-key',
      'https://docs.google.com/spreadsheets/d/sheet-1/export?format=csv&gid=2030871257',
      'https://docs.google.com/spreadsheets/d/sheet-1/export?format=csv&gid=1180992792',
    );

    expect(catalog.recipes[0]).toMatchObject({
      id: 'REC_001',
      name: 'Lentejas estofadas',
      allowedMealTypes: ['lunch'],
    });
    expect(catalog.ingredients[0]).toMatchObject({
      ingredientId: 'ING_0001',
      quantity: 137.5,
    });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      Authorization: 'Bearer token',
    });
  });
});

function textResponse(body: string): Response {
  return new Response(body, { status: 200 });
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
