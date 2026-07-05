import type { Catalog, FoodGroup, MealType, Recipe, WeeklyPlan } from '../types';
import { addDays } from './dates';
import { classifyRecipe, createFoodGroupCounts, type FoodGroupCounts } from './foodGroups';
import { isRecipeAllowedForMeal, MEAL_TYPES, setSlotRecipe } from './planner';

interface WeeklyTarget {
  readonly id: string;
  readonly groups: readonly FoodGroup[];
  readonly min: number;
  readonly max: number;
}

const WEEKLY_TARGETS: readonly WeeklyTarget[] = [
  { id: 'legumes', groups: ['legumes'], min: 3, max: 5 },
  { id: 'meat', groups: ['whiteMeat', 'redMeat'], min: 1, max: 2 },
  { id: 'fish', groups: ['fish'], min: 2, max: 4 },
  { id: 'eggs', groups: ['eggs'], min: 2, max: 4 },
];

const ALTERNATING_GROUPS: readonly FoodGroup[] = [
  'legumes',
  'fish',
  'whiteMeat',
  'redMeat',
  'eggs',
];

const SCORE_WEIGHT_OFFSET = 50;

interface CandidateRecord {
  readonly recipe: Recipe;
  readonly groups: ReadonlySet<FoodGroup>;
}

interface ScheduledRecord extends CandidateRecord {
  readonly date: string;
  readonly mealType: MealType;
}

export function generateRandomWeeklyPlan(plan: WeeklyPlan, catalog: Catalog): WeeklyPlan {
  const recipeGroupsById = new Map(
    catalog.recipes.map((recipe) => [recipe.id, classifyRecipe(recipe, catalog)]),
  );
  const groupCounts = createFoodGroupCounts();
  const selectedRecipeIds = new Set<string>();
  const scheduledRecords: ScheduledRecord[] = [];
  let nextPlan = plan;

  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const date = addDays(plan.weekStart, dayIndex);

    for (const mealType of MEAL_TYPES) {
      const recipe = pickRecipe(
        catalog.recipes,
        mealType,
        date,
        recipeGroupsById,
        groupCounts,
        selectedRecipeIds,
        scheduledRecords,
      );

      if (recipe) {
        const groups = recipeGroupsById.get(recipe.id) ?? new Set<FoodGroup>();
        nextPlan = setSlotRecipe(nextPlan, date, mealType, recipe.id);
        selectedRecipeIds.add(recipe.id);
        scheduledRecords.push({ date, mealType, recipe, groups });
        incrementGroupCounts(groupCounts, groups);
      }
    }
  }

  return nextPlan;
}

function pickRecipe(
  recipes: readonly Recipe[],
  mealType: MealType,
  date: string,
  recipeGroupsById: ReadonlyMap<string, ReadonlySet<FoodGroup>>,
  groupCounts: FoodGroupCounts,
  selectedRecipeIds: ReadonlySet<string>,
  scheduledRecords: readonly ScheduledRecord[],
): Recipe | null {
  const candidates = recipes.filter((recipe) => isRecipeAllowedForMeal(recipe, mealType));
  const vegetableCandidates = candidates.filter((recipe) =>
    hasVegetables(recipeGroupsById.get(recipe.id) ?? new Set<FoodGroup>()),
  );

  if (vegetableCandidates.length === 0) {
    return null;
  }

  const records = vegetableCandidates.map<CandidateRecord>((recipe) => ({
    recipe,
    groups: recipeGroupsById.get(recipe.id) ?? new Set<FoodGroup>(),
  }));
  const maxAwareRecords = records.filter(
    (record) => !hasReachedWeeklyMax(record.groups, groupCounts),
  );

  if (maxAwareRecords.length === 0) {
    return null;
  }

  const rotationAwareRecords = maxAwareRecords.filter((record) =>
    respectsFoodRotation(record.groups, date, mealType, scheduledRecords),
  );

  if (rotationAwareRecords.length === 0) {
    return null;
  }

  const repeatAwareRecords = preferRecords(
    rotationAwareRecords,
    (record) => !selectedRecipeIds.has(record.recipe.id),
  );
  const targetRecords = pickPendingTargetRecords(repeatAwareRecords, groupCounts);
  const finalRecords = targetRecords.length > 0 ? targetRecords : repeatAwareRecords;

  return pickWeightedRecipe(finalRecords, groupCounts, selectedRecipeIds);
}

function preferRecords(
  records: readonly CandidateRecord[],
  predicate: (record: CandidateRecord) => boolean,
): readonly CandidateRecord[] {
  const preferredRecords = records.filter(predicate);
  return preferredRecords.length > 0 ? preferredRecords : records;
}

function pickPendingTargetRecords(
  records: readonly CandidateRecord[],
  groupCounts: FoodGroupCounts,
): readonly CandidateRecord[] {
  const pendingTargets = WEEKLY_TARGETS.filter((target) => {
    return getTargetCount(groupCounts, target) < target.min && hasRecordForTarget(records, target);
  });
  const selectedTarget = randomItem(pendingTargets);

  return selectedTarget
    ? records.filter((record) => recordCoversTarget(record.groups, selectedTarget))
    : [];
}

function pickWeightedRecipe(
  records: readonly CandidateRecord[],
  groupCounts: FoodGroupCounts,
  selectedRecipeIds: ReadonlySet<string>,
): Recipe | null {
  const weightedRecords = records.map((record) => ({
    record,
    weight: Math.max(
      1,
      scoreRecipe(record.recipe, record.groups, groupCounts, selectedRecipeIds) +
        SCORE_WEIGHT_OFFSET,
    ),
  }));
  const totalWeight = weightedRecords.reduce((total, item) => total + item.weight, 0);
  let marker = Math.random() * totalWeight;

  for (const item of weightedRecords) {
    marker -= item.weight;

    if (marker <= 0) {
      return item.record.recipe;
    }
  }

  return weightedRecords.at(-1)?.record.recipe ?? null;
}

function randomItem<T>(items: readonly T[]): T | null {
  if (items.length === 0) {
    return null;
  }

  return items[Math.floor(Math.random() * items.length)] ?? null;
}

function hasVegetables(groups: ReadonlySet<FoodGroup>): boolean {
  return groups.has('vegetables');
}

function hasRecordForTarget(records: readonly CandidateRecord[], target: WeeklyTarget): boolean {
  return records.some((record) => recordCoversTarget(record.groups, target));
}

function hasReachedWeeklyMax(
  groups: ReadonlySet<FoodGroup>,
  groupCounts: FoodGroupCounts,
): boolean {
  return WEEKLY_TARGETS.some((target) => {
    return recordCoversTarget(groups, target) && getTargetCount(groupCounts, target) >= target.max;
  });
}

function scoreRecipe(
  recipe: Recipe,
  groups: ReadonlySet<FoodGroup>,
  groupCounts: FoodGroupCounts,
  selectedRecipeIds: ReadonlySet<string>,
): number {
  let score = selectedRecipeIds.has(recipe.id) ? -25 : 0;
  const hasPendingTarget = hasAnyPendingTarget(groupCounts);
  const coversPendingTarget = WEEKLY_TARGETS.some((target) => {
    return recordCoversTarget(groups, target) && getTargetCount(groupCounts, target) < target.min;
  });

  if (hasPendingTarget && !coversPendingTarget) {
    score -= 12;
  }

  for (const target of WEEKLY_TARGETS) {
    if (!recordCoversTarget(groups, target)) {
      continue;
    }

    const count = getTargetCount(groupCounts, target);

    if (count < target.min) {
      score += 18 + (target.min - count) * 2;
      continue;
    }

    if (count >= target.max) {
      score -= 40;
      continue;
    }

    score -= 2;
  }

  if (!WEEKLY_TARGETS.some((target) => recordCoversTarget(groups, target))) {
    score += 1;
  }

  return score;
}

function hasAnyPendingTarget(groupCounts: FoodGroupCounts): boolean {
  return WEEKLY_TARGETS.some((target) => getTargetCount(groupCounts, target) < target.min);
}

function getTargetCount(groupCounts: FoodGroupCounts, target: WeeklyTarget): number {
  return target.groups.reduce((total, group) => total + groupCounts[group], 0);
}

function recordCoversTarget(groups: ReadonlySet<FoodGroup>, target: WeeklyTarget): boolean {
  return target.groups.some((group) => groups.has(group));
}

function respectsFoodRotation(
  groups: ReadonlySet<FoodGroup>,
  date: string,
  mealType: MealType,
  scheduledRecords: readonly ScheduledRecord[],
): boolean {
  const rotationGroups = getRotationGroups(groups);

  if (rotationGroups.size === 0) {
    return true;
  }

  const previousDate = addDays(date, -1);

  return !scheduledRecords.some((record) => {
    if (!hasSharedGroup(rotationGroups, getRotationGroups(record.groups))) {
      return false;
    }

    if (record.date === date) {
      return true;
    }

    return (
      record.date === previousDate &&
      (record.mealType === mealType || (mealType === 'lunch' && record.mealType === 'dinner'))
    );
  });
}

function getRotationGroups(groups: ReadonlySet<FoodGroup>): Set<FoodGroup> {
  return new Set(ALTERNATING_GROUPS.filter((group) => groups.has(group)));
}

function hasSharedGroup(firstGroups: ReadonlySet<FoodGroup>, secondGroups: ReadonlySet<FoodGroup>) {
  return Array.from(firstGroups).some((group) => secondGroups.has(group));
}

function incrementGroupCounts(groupCounts: FoodGroupCounts, groups: ReadonlySet<FoodGroup>) {
  for (const group of groups) {
    groupCounts[group] += 1;
  }
}
