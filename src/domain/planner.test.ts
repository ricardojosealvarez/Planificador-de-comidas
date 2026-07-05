import { describe, expect, it } from 'vitest';
import type { Catalog, WeeklyPlan } from '../types';
import {
  buildShoppingList,
  buildShoppingListNote,
  buildWeeklyPlanCsv,
  buildWeeklyPlanXlsx,
  clearPlanSelections,
  createEmptyPlan,
  deserializePlan,
  isRecipeAllowedForMeal,
  mergeLatestPlan,
  sanitizePlanForCatalog,
  serializePlan,
  setPlanGeneralNotes,
  setSlotRecipe,
  setSlotDessert,
} from './planner';

const catalog: Catalog = {
  recipes: [
    {
      id: 'r1',
      name: 'Pasta',
      category: 'Pasta',
      allowedMealTypes: ['lunch'],
      servings: 2,
    },
    {
      id: 'r2',
      name: 'Ensalada',
      category: 'Verdura',
      allowedMealTypes: ['dinner'],
      servings: 2,
    },
  ],
  ingredients: [
    {
      recipeId: 'r1',
      recipeName: 'Pasta',
      ingredientId: 'tomate',
      ingredientName: 'Tomate',
      category: 'Verdura',
      quantity: 200,
      unit: 'g',
    },
    {
      recipeId: 'r2',
      recipeName: 'Ensalada',
      ingredientId: 'tomate-alternativo',
      ingredientName: 'Tomate',
      category: 'Verdura',
      quantity: 150,
      unit: 'ud',
    },
    {
      recipeId: 'r2',
      recipeName: 'Ensalada',
      ingredientId: 'lechuga',
      ingredientName: 'Lechuga',
      category: '',
      quantity: 0,
      unit: '',
    },
    {
      recipeId: 'r2',
      recipeName: 'Ensalada',
      ingredientId: 'agua',
      ingredientName: 'Agua',
      category: 'Líquido',
      quantity: 200,
      unit: 'ml',
    },
  ],
};

describe('planner domain', () => {
  it('crea un plan semanal con cinco franjas para siete dias', () => {
    const plan = createEmptyPlan('2026-06-15');

    expect(plan.slots).toHaveLength(35);
    expect(plan.slots[0]).toMatchObject({ date: '2026-06-15', mealType: 'breakfast' });
    expect(plan.slots[2]).toMatchObject({
      date: '2026-06-15',
      mealType: 'lunch',
      dessert: 'fruit',
    });
    expect(plan.slots[34]).toMatchObject({ date: '2026-06-21', mealType: 'dinner' });
  });

  it('borra recetas y postres manteniendo persona y semana', () => {
    let plan = createEmptyPlan('2026-06-15', 'Ana Perez');
    plan = setSlotRecipe(plan, '2026-06-15', 'lunch', 'r1');
    plan = setSlotDessert(plan, '2026-06-15', 'lunch', 'yogurt');

    const clearedPlan = clearPlanSelections(plan);

    expect(clearedPlan.weekStart).toBe('2026-06-15');
    expect(clearedPlan.personName).toBe('Ana Perez');
    expect(clearedPlan.slots.every((slot) => slot.recipeId === null)).toBe(true);
    expect(clearedPlan.slots.every((slot) => slot.dessert === null)).toBe(true);
  });

  it('guarda y recupera notas generales', () => {
    const plan = setPlanGeneralNotes(createEmptyPlan('2026-06-15'), 'Preparar táper el martes');

    expect(plan.generalNotes).toBe('Preparar táper el martes');
    expect(deserializePlan(serializePlan(plan)).generalNotes).toBe('Preparar táper el martes');
  });

  it('actualiza el postre de comida y cena', () => {
    const plan = setSlotDessert(createEmptyPlan('2026-06-15'), '2026-06-15', 'lunch', 'yogurt');

    expect(
      plan.slots.find((slot) => slot.date === '2026-06-15' && slot.mealType === 'lunch')?.dessert,
    ).toBe('yogurt');
  });

  it('exporta el menu semanal como tabla CSV equivalente al PDF', () => {
    let plan = createEmptyPlan('2026-06-15', 'Ana Perez');
    plan = setSlotRecipe(plan, '2026-06-15', 'lunch', 'r1');
    plan = setSlotDessert(plan, '2026-06-15', 'lunch', 'yogurt');
    plan = setPlanGeneralNotes(plan, 'Preparar táper');

    expect(buildWeeklyPlanCsv(plan, catalog)).toContain('Planificador de comidas de Ana Perez');
    expect(buildWeeklyPlanCsv(plan, catalog)).toContain(
      'Dia,Desayuno,Aperitivo,Comida,Merienda,Cena',
    );
    expect(buildWeeklyPlanCsv(plan, catalog)).toContain(
      '"lunes\n15/06/2026",,,"Pasta\nPostre: Yogur",,',
    );
    expect(buildWeeklyPlanCsv(plan, catalog)).toContain('Notas Generales,Preparar táper');
  });

  it('exporta un XLSX con cabecera formateada y dia multilínea', () => {
    let plan = createEmptyPlan('2026-06-15', 'Ana Perez');
    plan = setSlotRecipe(plan, '2026-06-15', 'lunch', 'r1');
    plan = setSlotDessert(plan, '2026-06-15', 'lunch', 'yogurt');

    const xlsxBytes = buildWeeklyPlanXlsx(plan, catalog);
    const xlsxText = new TextDecoder().decode(xlsxBytes);

    expect(
      Array.from(xlsxBytes.slice(0, 2))
        .map((byte) => String.fromCharCode(byte))
        .join(''),
    ).toBe('PK');
    expect(xlsxText).toContain('xl/worksheets/sheet1.xml');
    expect(xlsxText).toContain('xl/styles.xml');
    expect(xlsxText).toContain('<fgColor rgb="FF1F4E78"/>');
    expect(xlsxText).toContain(
      '<c r="A4" s="1" t="inlineStr"><is><t xml:space="preserve">Día</t></is></c>',
    );
    expect(xlsxText).toContain(
      '<c r="B4" s="1" t="inlineStr"><is><t xml:space="preserve">Desayuno</t></is></c>',
    );
    expect(xlsxText).toContain(
      '<c r="A5" s="4" t="inlineStr"><is><t xml:space="preserve">lunes&#10;15/06/2026</t></is></c>',
    );
    expect(xlsxText).toContain('Pasta&#10;Postre: Yogur');
  });

  it('genera una lista de compra agrupada por ingrediente', () => {
    let plan = createEmptyPlan('2026-06-15');
    plan = setSlotRecipe(plan, '2026-06-15', 'lunch', 'r1');
    plan = setSlotRecipe(plan, '2026-06-16', 'dinner', 'r2');

    expect(buildShoppingList(plan, catalog)).toEqual([
      {
        ingredientId: 'lechuga',
        ingredientName: 'Lechuga',
        category: '',
        quantity: 0,
        unit: '',
        recipeNames: ['Ensalada'],
      },
      {
        ingredientId: 'tomate',
        ingredientName: 'Tomate',
        category: 'Verdura',
        quantity: 350,
        unit: 'g',
        recipeNames: ['Ensalada', 'Pasta'],
      },
    ]);
  });

  it('agrupa ingredientes por nombre aunque tengan IDs distintos', () => {
    let plan = createEmptyPlan('2026-06-15');
    plan = setSlotRecipe(plan, '2026-06-15', 'lunch', 'r1');
    plan = setSlotRecipe(plan, '2026-06-16', 'dinner', 'r2');

    const tomatoItems = buildShoppingList(plan, catalog).filter(
      (item) => item.ingredientName === 'Tomate',
    );

    expect(tomatoItems).toHaveLength(1);
    expect(tomatoItems[0]).toMatchObject({
      quantity: 350,
      unit: 'g',
    });
  });

  it('excluye agua de la lista de compra', () => {
    let plan = createEmptyPlan('2026-06-15');
    plan = setSlotRecipe(plan, '2026-06-16', 'dinner', 'r2');

    expect(buildShoppingList(plan, catalog).some((item) => item.ingredientName === 'Agua')).toBe(
      false,
    );
  });

  it('genera una nota de compra agrupada por tipo de ingrediente', () => {
    let plan = createEmptyPlan('2026-06-15');
    plan = setSlotRecipe(plan, '2026-06-15', 'lunch', 'r1');
    plan = setSlotRecipe(plan, '2026-06-16', 'dinner', 'r2');

    expect(buildShoppingListNote(buildShoppingList(plan, catalog), plan.weekStart)).toBe(
      [
        'Lista de la Compra',
        'Semana del 15/06/2026 al 21/06/2026',
        'Verdura\n- Tomate: 350 g',
        '- Lechuga: cantidad no especificada',
      ].join('\n\n'),
    );
  });

  it('serializa y deserializa planes', () => {
    const plan = createEmptyPlan('2026-06-15');

    expect(deserializePlan(serializePlan(plan))).toEqual(plan);
  });

  it('elige la version mas reciente por updatedAt', () => {
    const localPlan: WeeklyPlan = {
      ...createEmptyPlan('2026-06-15'),
      updatedAt: '2026-06-20T10:00:00.000Z',
    };
    const remotePlan: WeeklyPlan = { ...localPlan, updatedAt: '2026-06-20T11:00:00.000Z' };

    expect(mergeLatestPlan(localPlan, remotePlan)).toBe(remotePlan);
  });

  it('detecta si una receta esta permitida para una franja', () => {
    expect(isRecipeAllowedForMeal(catalog.recipes[0], 'lunch')).toBe(true);
    expect(isRecipeAllowedForMeal(catalog.recipes[0], 'dinner')).toBe(false);
  });

  it('elimina del plan recetas no permitidas para la franja', () => {
    let plan = createEmptyPlan('2026-06-15');
    plan = setSlotRecipe(plan, '2026-06-15', 'dinner', 'r1');
    plan = setSlotRecipe(plan, '2026-06-16', 'dinner', 'r2');

    const sanitizedPlan = sanitizePlanForCatalog(plan, catalog);

    expect(
      sanitizedPlan.slots.find((slot) => slot.date === '2026-06-15' && slot.mealType === 'dinner')
        ?.recipeId,
    ).toBeNull();
    expect(
      sanitizedPlan.slots.find((slot) => slot.date === '2026-06-16' && slot.mealType === 'dinner')
        ?.recipeId,
    ).toBe('r2');
  });
});
