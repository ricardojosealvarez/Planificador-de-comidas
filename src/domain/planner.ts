import type {
  Catalog,
  DessertType,
  MealSlot,
  MealType,
  Recipe,
  PlanSummary,
  ShoppingListItem,
  WeeklyPlan,
} from '../types';
import { addDays } from './dates';

export const MEAL_TYPES: readonly MealType[] = [
  'breakfast',
  'morningSnack',
  'lunch',
  'afternoonSnack',
  'dinner',
];

export const DESSERT_MEAL_TYPES: readonly MealType[] = ['lunch', 'dinner'];

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: 'Desayuno',
  morningSnack: 'Aperitivo',
  lunch: 'Comida',
  afternoonSnack: 'Merienda',
  dinner: 'Cena',
};

export const DESSERT_LABELS: Record<DessertType, string> = {
  fruit: 'Fruta',
  yogurt: 'Yogur',
};

export function createEmptyPlan(weekStart: string, personName = ''): WeeklyPlan {
  return {
    id: createPlanId(weekStart, personName),
    weekStart,
    personName,
    generalNotes: '',
    slots: Array.from({ length: 7 }).flatMap((_, dayIndex) =>
      MEAL_TYPES.map<MealSlot>((mealType) => ({
        date: addDays(weekStart, dayIndex),
        mealType,
        recipeId: null,
        dessert: DESSERT_MEAL_TYPES.includes(mealType) ? 'fruit' : null,
      })),
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function clearPlanSelections(plan: WeeklyPlan): WeeklyPlan {
  return {
    ...plan,
    slots: plan.slots.map((slot) => ({
      ...slot,
      recipeId: null,
      dessert: null,
    })),
    updatedAt: new Date().toISOString(),
  };
}

export function setSlotDessert(
  plan: WeeklyPlan,
  date: string,
  mealType: MealType,
  dessert: DessertType,
): WeeklyPlan {
  if (!DESSERT_MEAL_TYPES.includes(mealType)) {
    return plan;
  }

  return {
    ...plan,
    slots: plan.slots.map((slot) =>
      slot.date === date && slot.mealType === mealType ? { ...slot, dessert } : slot,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function setPlanGeneralNotes(plan: WeeklyPlan, generalNotes: string): WeeklyPlan {
  return {
    ...plan,
    generalNotes,
    updatedAt: new Date().toISOString(),
  };
}

export function setPlanPersonName(plan: WeeklyPlan, personName: string): WeeklyPlan {
  return {
    ...plan,
    id: createPlanId(plan.weekStart, personName),
    personName,
    updatedAt: new Date().toISOString(),
  };
}

export function setSlotRecipe(
  plan: WeeklyPlan,
  date: string,
  mealType: MealType,
  recipeId: string | null,
): WeeklyPlan {
  return {
    ...plan,
    slots: plan.slots.map((slot) =>
      slot.date === date && slot.mealType === mealType ? { ...slot, recipeId } : slot,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function isRecipeAllowedForMeal(recipe: Recipe, mealType: MealType): boolean {
  if (!recipe.allowedMealTypes || recipe.allowedMealTypes.length === 0) {
    return true;
  }

  return recipe.allowedMealTypes.includes(mealType);
}

export function sanitizePlanForCatalog(plan: WeeklyPlan, catalog: Catalog): WeeklyPlan {
  const recipeById = new Map(catalog.recipes.map((recipe) => [recipe.id, recipe]));
  let changed = false;

  const slots = plan.slots.map((slot) => {
    if (!slot.recipeId) {
      return slot;
    }

    const recipe = recipeById.get(slot.recipeId);

    if (recipe && isRecipeAllowedForMeal(recipe, slot.mealType)) {
      return slot;
    }

    changed = true;
    return { ...slot, recipeId: null };
  });

  return changed ? { ...plan, slots, updatedAt: new Date().toISOString() } : plan;
}

export function serializePlan(plan: WeeklyPlan): string {
  return JSON.stringify(plan);
}

export function deserializePlan(rawPlan: string): WeeklyPlan {
  const parsedPlan = JSON.parse(rawPlan) as WeeklyPlan;

  if (!parsedPlan.weekStart || !Array.isArray(parsedPlan.slots)) {
    throw new Error('Plan semanal inválido');
  }

  return normalizePlanSlots(parsedPlan);
}

export function mergeLatestPlan(localPlan: WeeklyPlan, remotePlan: WeeklyPlan | null): WeeklyPlan {
  if (!remotePlan) {
    return localPlan;
  }

  return new Date(remotePlan.updatedAt).getTime() > new Date(localPlan.updatedAt).getTime()
    ? remotePlan
    : localPlan;
}

export function buildWeeklyPlanCsv(plan: WeeklyPlan, catalog: Catalog): string {
  const recipeById = new Map(catalog.recipes.map((recipe) => [recipe.id, recipe]));
  const title = plan.personName.trim()
    ? `Planificador de comidas de ${plan.personName.trim()}`
    : 'Planificador de comidas';
  const rows = [
    [title],
    [
      `Semana del ${formatShortDate(plan.weekStart)} al ${formatShortDate(addDays(plan.weekStart, 6))}`,
    ],
    [],
    ['Dia', ...MEAL_TYPES.map((mealType) => MEAL_LABELS[mealType])],
    ...Array.from({ length: 7 }).map((_, dayIndex) => {
      const date = addDays(plan.weekStart, dayIndex);

      return [
        `${formatWeekday(date)} ${formatShortDate(date)}`,
        ...MEAL_TYPES.map((mealType) => formatWeeklyPlanCsvSlot(plan, recipeById, date, mealType)),
      ];
    }),
  ];

  if (plan.generalNotes.trim()) {
    rows.push([], ['Notas Generales', plan.generalNotes.trim()]);
  }

  return `${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

export function buildWeeklyPlanSpreadsheetHtml(plan: WeeklyPlan, catalog: Catalog): string {
  const recipeById = new Map(catalog.recipes.map((recipe) => [recipe.id, recipe]));
  const title = plan.personName.trim()
    ? `Planificador de comidas de ${plan.personName.trim()}`
    : 'Planificador de comidas';
  const weekLabel = `Semana del ${formatShortDate(plan.weekStart)} al ${formatShortDate(
    addDays(plan.weekStart, 6),
  )}`;
  const dayRows = Array.from({ length: 7 })
    .map((_, dayIndex) => {
      const date = addDays(plan.weekStart, dayIndex);
      const cells = MEAL_TYPES.map(
        (mealType) =>
          `<td>${escapeHtml(formatWeeklyPlanCsvSlot(plan, recipeById, date, mealType))}</td>`,
      ).join('');

      return `<tr><th>${escapeHtml(formatWeekday(date))}<span>${escapeHtml(
        formatShortDate(date),
      )}</span></th>${cells}</tr>`;
    })
    .join('');
  const notes = plan.generalNotes.trim();
  const notesRow = notes
    ? `<p class="notes"><strong>Notas Generales:</strong> ${escapeHtml(notes)}</p>`
    : '';

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<style>
  body { color: #111827; font-family: Arial, sans-serif; }
  h1 { font-size: 18pt; margin: 0 0 6px; }
  p { color: #4b5563; margin: 0 0 10px; }
  table { border-collapse: collapse; table-layout: fixed; width: 100%; }
  th, td { border: 1px solid #9ca3af; font-size: 10pt; padding: 7px; text-align: left; vertical-align: top; white-space: pre-line; }
  thead th { background: #1f4e78; color: #ffffff; font-weight: 800; }
  tbody th { background: #f3f4f6; text-transform: capitalize; width: 90px; }
  tbody th span { color: #4b5563; display: block; font-size: 8.5pt; font-weight: 600; margin-top: 4px; }
  .notes { border: 1px solid #9ca3af; margin-top: 10px; padding: 7px; white-space: pre-line; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(weekLabel)}</p>
<table>
<thead><tr><th>Día</th>${MEAL_TYPES.map((mealType) => `<th>${escapeHtml(MEAL_LABELS[mealType])}</th>`).join('')}</tr></thead>
<tbody>${dayRows}</tbody>
</table>
${notesRow}
</body>
</html>`;
}

function formatWeeklyPlanCsvSlot(
  plan: WeeklyPlan,
  recipeById: ReadonlyMap<string, Recipe>,
  date: string,
  mealType: MealType,
): string {
  const slot = plan.slots.find(
    (candidate) => candidate.date === date && candidate.mealType === mealType,
  );
  const recipeName = slot?.recipeId ? recipeById.get(slot.recipeId)?.name : null;

  if (!recipeName) {
    return '';
  }

  if (!slot?.dessert || !DESSERT_MEAL_TYPES.includes(mealType)) {
    return recipeName;
  }

  return `${recipeName}
Postre: ${DESSERT_LABELS[slot.dessert]}`;
}

export function buildShoppingList(plan: WeeklyPlan, catalog: Catalog): ShoppingListItem[] {
  const recipeById = new Map(catalog.recipes.map((recipe) => [recipe.id, recipe]));
  const selectedRecipes = plan.slots
    .map((slot) => (slot.recipeId ? recipeById.get(slot.recipeId) : undefined))
    .filter((recipe): recipe is Recipe => Boolean(recipe));

  const selectedRecipeIds = new Set(selectedRecipes.map((recipe) => recipe.id));
  const selectedRecipeNameById = new Map(selectedRecipes.map((recipe) => [recipe.id, recipe.name]));
  const groupedItems = new Map<string, ShoppingListItem>();

  for (const ingredient of catalog.ingredients) {
    if (!selectedRecipeIds.has(ingredient.recipeId)) {
      continue;
    }

    const key = normalizeShoppingIngredientName(ingredient.ingredientName);

    if (key === 'agua') {
      continue;
    }

    const currentItem = groupedItems.get(key);
    const recipeName = selectedRecipeNameById.get(ingredient.recipeId) ?? ingredient.recipeName;
    const unit = currentItem?.unit || ingredient.unit;

    groupedItems.set(key, {
      ingredientId: currentItem?.ingredientId ?? ingredient.ingredientId,
      ingredientName: currentItem?.ingredientName ?? ingredient.ingredientName,
      category: currentItem?.category || ingredient.category,
      quantity: (currentItem?.quantity ?? 0) + ingredient.quantity,
      unit,
      recipeNames: Array.from(new Set([...(currentItem?.recipeNames ?? []), recipeName])).sort(),
    });
  }

  return Array.from(groupedItems.values()).sort((first, second) =>
    first.ingredientName.localeCompare(second.ingredientName, 'es'),
  );
}

export function buildShoppingListNote(
  items: readonly ShoppingListItem[],
  weekStart?: string,
): string {
  const header = ['Lista de la Compra', weekStart ? formatWeekLabel(weekStart) : null].filter(
    (line): line is string => Boolean(line),
  );

  if (items.length === 0) {
    return [...header, 'No hay ingredientes planificados.'].join('\n\n');
  }

  const itemsByCategory = items.reduce<Map<string, ShoppingListItem[]>>((groups, item) => {
    const category = item.category.trim();

    if (!category) {
      return groups;
    }

    groups.set(category, [...(groups.get(category) ?? []), item]);
    return groups;
  }, new Map());
  const categoryBlocks = Array.from(itemsByCategory.entries())
    .sort(([firstCategory], [secondCategory]) => firstCategory.localeCompare(secondCategory, 'es'))
    .map(([category, categoryItems]) => {
      const lines = categoryItems
        .slice()
        .sort((first, second) => first.ingredientName.localeCompare(second.ingredientName, 'es'))
        .map((item) => `- ${item.ingredientName}: ${formatShoppingQuantity(item)}`);

      return [category, ...lines].join('\n');
    });

  const uncategorizedLines = items
    .filter((item) => !item.category.trim())
    .sort((first, second) => first.ingredientName.localeCompare(second.ingredientName, 'es'))
    .map((item) => `- ${item.ingredientName}: ${formatShoppingQuantity(item)}`);

  return [...header, ...categoryBlocks, ...uncategorizedLines].join('\n\n');
}

function formatWeekLabel(weekStart: string): string {
  return `Semana del ${formatShortDate(weekStart)} al ${formatShortDate(addDays(weekStart, 6))}`;
}

function formatShortDate(date: string): string {
  const [year, month, day] = date.split('-');

  return `${day}/${month}/${year}`;
}

function formatShoppingQuantity(item: ShoppingListItem): string {
  if (!item.unit.trim()) {
    return 'cantidad no especificada';
  }

  const quantity = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(
    item.quantity,
  );

  return `${quantity} ${item.unit}`;
}

function formatWeekday(dateIso: string): string {
  return new Intl.DateTimeFormat('es-ES', { weekday: 'long' }).format(
    new Date(`${dateIso}T00:00:00.000Z`),
  );
}

function escapeCsvCell(value: string): string {
  if (!/[",\n\r]/.test(value)) {
    return value;
  }

  return `"${value.replace(/"/g, '""')}"`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeShoppingIngredientName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b(cebollas|zanahorias|puerros)\b/g, (match) => match.slice(0, -1));
}

function normalizePlanSlots(plan: WeeklyPlan): WeeklyPlan {
  const slotsByKey = new Map(plan.slots.map((slot) => [`${slot.date}.${slot.mealType}`, slot]));

  return {
    ...plan,
    id: plan.id || createPlanId(plan.weekStart, plan.personName ?? ''),
    personName: plan.personName ?? '',
    generalNotes: plan.generalNotes ?? '',
    slots: Array.from({ length: 7 }).flatMap((_, dayIndex) => {
      const date = addDays(plan.weekStart, dayIndex);

      return MEAL_TYPES.map<MealSlot>((mealType) => {
        const slot = slotsByKey.get(`${date}.${mealType}`);

        return {
          date,
          mealType,
          recipeId: slot?.recipeId ?? null,
          dessert: DESSERT_MEAL_TYPES.includes(mealType) ? (slot?.dessert ?? 'fruit') : null,
        };
      });
    }),
  };
}

export function createPlanId(weekStart: string, personName: string): string {
  const normalizedName = personName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return normalizedName ? `week-${weekStart}-${normalizedName}` : `week-${weekStart}`;
}

export function filterPlanSummaries(
  summaries: readonly PlanSummary[],
  query: string,
): readonly PlanSummary[] {
  const normalizedQuery = query.trim().toLowerCase();

  if (!normalizedQuery) {
    return summaries;
  }

  return summaries.filter((summary) =>
    `${summary.weekStart} ${summary.personName}`.toLowerCase().includes(normalizedQuery),
  );
}
