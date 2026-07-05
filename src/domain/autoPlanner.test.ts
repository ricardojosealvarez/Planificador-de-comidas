import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Catalog, FoodGroup, MealSlot, Recipe } from '../types';
import { generateRandomWeeklyPlan } from './autoPlanner';
import { classifyRecipe } from './foodGroups';
import { createEmptyPlan } from './planner';

const recipes: readonly Recipe[] = [
  createRecipe('breakfast', 'Tostada con tomate', 'Desayuno', ['breakfast']),
  createRecipe('breakfast-alt', 'Avena con zanahoria', 'Desayuno', ['breakfast']),
  createRecipe('morning-snack', 'Pepino con frutos secos', 'Snack', ['morningSnack']),
  createRecipe('morning-snack-alt', 'Tomate con queso', 'Snack', ['morningSnack']),
  createRecipe('legume-lunch', 'Lentejas con verduras', 'Legumbre', ['lunch']),
  createRecipe('legume-lunch-alt', 'Garbanzos con espinacas', 'Legumbre', ['lunch']),
  createRecipe('fish-lunch', 'Salmón con pimientos', 'Pescado', ['lunch']),
  createRecipe('fish-lunch-alt', 'Atún con tomate', 'Pescado', ['lunch']),
  createRecipe('chicken-lunch', 'Pollo con calabacín', 'Plancha', ['lunch']),
  createRecipe('beef-lunch', 'Ternera con verduras', 'Carne', ['lunch']),
  createRecipe('egg-lunch', 'Tortilla de espinacas', 'Huevos', ['lunch']),
  createRecipe('egg-lunch-alt', 'Huevos con pimientos', 'Huevos', ['lunch']),
  createRecipe('legume-dinner', 'Alubias con verduras', 'Legumbre', ['dinner']),
  createRecipe('legume-dinner-alt', 'Hummus con zanahoria', 'Legumbre', ['dinner']),
  createRecipe('egg-dinner', 'Tortilla de verduras', 'Huevos', ['dinner']),
  createRecipe('egg-dinner-alt', 'Huevos con tomate', 'Huevos', ['dinner']),
  createRecipe('fish-dinner', 'Merluza con verduras', 'Pescado', ['dinner']),
  createRecipe('fish-dinner-alt', 'Bacalao con pimiento', 'Pescado', ['dinner']),
  createRecipe('chicken-dinner', 'Pavo con verduras', 'Plancha', ['dinner']),
  createRecipe('beef-dinner', 'Ternera con calabacín', 'Carne', ['dinner']),
  createRecipe('afternoon-snack', 'Zanahoria con yogur', 'Snack', ['afternoonSnack']),
  createRecipe('afternoon-snack-alt', 'Pepino con queso', 'Snack', ['afternoonSnack']),
];

const catalog: Catalog = {
  recipes,
  ingredients: [],
};

describe('generateRandomWeeklyPlan', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rellena toda la semana respetando las franjas permitidas y verduras en cada comida', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    const plan = generateRandomWeeklyPlan(createEmptyPlan('2026-06-15'), catalog);

    expect(plan.slots.every((slot) => slot.recipeId)).toBe(true);
    expect(plan.slots).toHaveLength(35);

    for (const slot of plan.slots) {
      const recipe = findRecipe(slot);
      const groups = classifyRecipe(recipe, catalog);
      expect(recipe.allowedMealTypes).toContain(slot.mealType);
      expect(groups.has('vegetables')).toBe(true);
    }
  });

  it('cumple objetivos semanales y alterna alimentos principales', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.35);

    const plan = generateRandomWeeklyPlan(createEmptyPlan('2026-06-15'), catalog);

    expect(countTarget(plan.slots, ['legumes'])).toBeGreaterThanOrEqual(3);
    expect(countTarget(plan.slots, ['legumes'])).toBeLessThanOrEqual(5);
    expect(countTarget(plan.slots, ['whiteMeat', 'redMeat'])).toBeGreaterThanOrEqual(1);
    expect(countTarget(plan.slots, ['whiteMeat', 'redMeat'])).toBeLessThanOrEqual(2);
    expect(countTarget(plan.slots, ['fish'])).toBeGreaterThanOrEqual(2);
    expect(countTarget(plan.slots, ['fish'])).toBeLessThanOrEqual(4);
    expect(countTarget(plan.slots, ['eggs'])).toBeGreaterThanOrEqual(2);
    expect(countTarget(plan.slots, ['eggs'])).toBeLessThanOrEqual(4);

    for (const slot of plan.slots) {
      expect(hasSameDayConflict(slot, plan.slots)).toBe(false);
      expect(hasPreviousDayConflict(slot, plan.slots)).toBe(false);
      expect(hasPreviousDinnerLunchConflict(slot, plan.slots)).toBe(false);
    }
  });

  it('varía la primera comida al generar semanas con distinta aleatoriedad', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    const firstPlan = generateRandomWeeklyPlan(createEmptyPlan('2026-06-15'), catalog);

    randomSpy.mockReturnValue(0.99);
    const secondPlan = generateRandomWeeklyPlan(createEmptyPlan('2026-06-15'), catalog);

    expect(firstPlan.slots[0]?.recipeId).not.toBe(secondPlan.slots[0]?.recipeId);
  });
});

function createRecipe(
  id: string,
  name: string,
  category: string,
  allowedMealTypes: Recipe['allowedMealTypes'],
): Recipe {
  return { id, name, category, allowedMealTypes, servings: 1 };
}

function findRecipe(slot: MealSlot): Recipe {
  const recipe = recipes.find((candidate) => candidate.id === slot.recipeId);

  if (!recipe) {
    throw new Error(`No se encontró la receta ${slot.recipeId ?? ''}`);
  }

  return recipe;
}

function countTarget(slots: readonly MealSlot[], groups: readonly FoodGroup[]): number {
  return slots.filter((slot) => hasAnyGroup(slot, groups)).length;
}

function hasSameDayConflict(slot: MealSlot, slots: readonly MealSlot[]): boolean {
  return slots.some((candidate) => {
    return (
      candidate !== slot && candidate.date === slot.date && hasSharedRotationGroup(slot, candidate)
    );
  });
}

function hasPreviousDayConflict(slot: MealSlot, slots: readonly MealSlot[]): boolean {
  return slots.some((candidate) => {
    return (
      candidate.mealType === slot.mealType &&
      candidate.date === addOneDayBefore(slot.date) &&
      hasSharedRotationGroup(slot, candidate)
    );
  });
}

function hasPreviousDinnerLunchConflict(slot: MealSlot, slots: readonly MealSlot[]): boolean {
  if (slot.mealType !== 'lunch') {
    return false;
  }

  return slots.some((candidate) => {
    return (
      candidate.mealType === 'dinner' &&
      candidate.date === addOneDayBefore(slot.date) &&
      hasSharedRotationGroup(slot, candidate)
    );
  });
}

function hasSharedRotationGroup(firstSlot: MealSlot, secondSlot: MealSlot): boolean {
  const rotationGroups: readonly FoodGroup[] = ['legumes', 'fish', 'whiteMeat', 'redMeat', 'eggs'];
  return rotationGroups.some(
    (group) => hasAnyGroup(firstSlot, [group]) && hasAnyGroup(secondSlot, [group]),
  );
}

function hasAnyGroup(slot: MealSlot, groups: readonly FoodGroup[]): boolean {
  const recipe = findRecipe(slot);
  const recipeGroups = classifyRecipe(recipe, catalog);
  return groups.some((group) => recipeGroups.has(group));
}

function addOneDayBefore(dateIso: string): string {
  const date = new Date(`${dateIso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
