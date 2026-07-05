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
        `${formatWeekday(date)}\n${formatShortDate(date)}`,
        ...MEAL_TYPES.map((mealType) => formatWeeklyPlanCsvSlot(plan, recipeById, date, mealType)),
      ];
    }),
  ];

  if (plan.generalNotes.trim()) {
    rows.push([], ['Notas Generales', plan.generalNotes.trim()]);
  }

  return `${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n')}\n`;
}

export function buildWeeklyPlanXlsx(plan: WeeklyPlan, catalog: Catalog): Uint8Array {
  const recipeById = new Map(catalog.recipes.map((recipe) => [recipe.id, recipe]));
  const title = plan.personName.trim()
    ? `Planificador de comidas de ${plan.personName.trim()}`
    : 'Planificador de comidas';
  const weekLabel = `Semana del ${formatShortDate(plan.weekStart)} al ${formatShortDate(
    addDays(plan.weekStart, 6),
  )}`;
  const rows: readonly XlsxRow[] = [
    { index: 1, cells: [{ ref: 'A1', value: title, style: 2 }], height: 24 },
    { index: 2, cells: [{ ref: 'A2', value: weekLabel, style: 3 }], height: 20 },
    {
      index: 4,
      cells: [
        { ref: 'A4', value: 'Día', style: 1 },
        ...MEAL_TYPES.map<XlsxCell>((mealType, mealIndex) => ({
          ref: `${columnName(mealIndex + 2)}4`,
          value: MEAL_LABELS[mealType],
          style: 1,
        })),
      ],
      height: 22,
    },
    ...Array.from({ length: 7 }).map<XlsxRow>((_, dayIndex) => {
      const date = addDays(plan.weekStart, dayIndex);
      const rowIndex = dayIndex + 5;

      return {
        index: rowIndex,
        cells: [
          {
            ref: `A${rowIndex}`,
            value: `${formatWeekday(date)}\n${formatShortDate(date)}`,
            style: 4,
          },
          ...MEAL_TYPES.map<XlsxCell>((mealType, mealIndex) => ({
            ref: `${columnName(mealIndex + 2)}${rowIndex}`,
            value: formatWeeklyPlanCsvSlot(plan, recipeById, date, mealType),
            style: 5,
          })),
        ],
        height: 42,
      };
    }),
  ];
  const notes = plan.generalNotes.trim();
  const noteRows: readonly XlsxRow[] = notes
    ? [
        {
          index: 13,
          cells: [
            { ref: 'A13', value: 'Notas Generales', style: 4 },
            { ref: 'B13', value: notes, style: 5 },
          ],
          height: 32,
        },
      ]
    : [];

  return createZip([
    { path: '[Content_Types].xml', content: CONTENT_TYPES_XML },
    { path: '_rels/.rels', content: ROOT_RELS_XML },
    { path: 'xl/workbook.xml', content: WORKBOOK_XML },
    { path: 'xl/_rels/workbook.xml.rels', content: WORKBOOK_RELS_XML },
    { path: 'xl/styles.xml', content: STYLES_XML },
    { path: 'xl/worksheets/sheet1.xml', content: buildWeeklyPlanSheetXml([...rows, ...noteRows]) },
  ]);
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

interface XlsxCell {
  readonly ref: string;
  readonly value: string;
  readonly style: number;
}

interface XlsxRow {
  readonly index: number;
  readonly cells: readonly XlsxCell[];
  readonly height?: number;
}

interface ZipFile {
  readonly path: string;
  readonly content: string;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

const WORKBOOK_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Menú semanal" sheetId="1" r:id="rId1"/></sheets></workbook>`;

const WORKBOOK_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Arial"/></font><font><b/><sz val="16"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF9CA3AF"/></left><right style="thin"><color rgb="FF9CA3AF"/></right><top style="thin"><color rgb="FF9CA3AF"/></top><bottom style="thin"><color rgb="FF9CA3AF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf><xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function buildWeeklyPlanSheetXml(rows: readonly XlsxRow[]): string {
  const rowXml = rows
    .map((row) => {
      const height = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      const cells = row.cells.map(formatXlsxCell).join('');

      return `<row r="${row.index}"${height}>${cells}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="2" width="24" customWidth="1"/><col min="3" max="3" width="20" customWidth="1"/><col min="4" max="4" width="28" customWidth="1"/><col min="5" max="5" width="24" customWidth="1"/><col min="6" max="6" width="28" customWidth="1"/></cols><sheetData>${rowXml}</sheetData><mergeCells count="2"><mergeCell ref="A1:F1"/><mergeCell ref="A2:F2"/></mergeCells></worksheet>`;
}

function formatXlsxCell(cell: XlsxCell): string {
  return `<c r="${cell.ref}" s="${cell.style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(
    cell.value,
  )}</t></is></c>`;
}

function columnName(index: number): string {
  let currentIndex = index;
  let name = '';

  while (currentIndex > 0) {
    const remainder = (currentIndex - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    currentIndex = Math.floor((currentIndex - 1) / 26);
  }

  return name;
}

function createZip(files: readonly ZipFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const contentBytes = encoder.encode(file.content);
    const crc = crc32(contentBytes);
    const localHeader = createLocalZipHeader(nameBytes, contentBytes, crc);
    const centralHeader = createCentralZipHeader(nameBytes, contentBytes, crc, offset);

    localParts.push(localHeader, contentBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + contentBytes.length;
  }

  const centralDirectorySize = centralParts.reduce((total, part) => total + part.length, 0);
  return concatBytes([
    ...localParts,
    ...centralParts,
    createEndOfCentralDirectory(files.length, centralDirectorySize, offset),
  ]);
}

function createLocalZipHeader(
  nameBytes: Uint8Array,
  contentBytes: Uint8Array,
  crc: number,
): Uint8Array {
  const header = new Uint8Array(30 + nameBytes.length);
  const view = new DataView(header.buffer);

  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, 0, true);
  view.setUint32(14, crc, true);
  view.setUint32(18, contentBytes.length, true);
  view.setUint32(22, contentBytes.length, true);
  view.setUint16(26, nameBytes.length, true);
  view.setUint16(28, 0, true);
  header.set(nameBytes, 30);

  return header;
}

function createCentralZipHeader(
  nameBytes: Uint8Array,
  contentBytes: Uint8Array,
  crc: number,
  offset: number,
): Uint8Array {
  const header = new Uint8Array(46 + nameBytes.length);
  const view = new DataView(header.buffer);

  view.setUint32(0, 0x02014b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(6, 20, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, 0, true);
  view.setUint16(14, 0, true);
  view.setUint32(16, crc, true);
  view.setUint32(20, contentBytes.length, true);
  view.setUint32(24, contentBytes.length, true);
  view.setUint16(28, nameBytes.length, true);
  view.setUint16(30, 0, true);
  view.setUint16(32, 0, true);
  view.setUint16(34, 0, true);
  view.setUint16(36, 0, true);
  view.setUint32(38, 0, true);
  view.setUint32(42, offset, true);
  header.set(nameBytes, 46);

  return header;
}

function createEndOfCentralDirectory(
  fileCount: number,
  centralDirectorySize: number,
  centralDirectoryOffset: number,
): Uint8Array {
  const header = new Uint8Array(22);
  const view = new DataView(header.buffer);

  view.setUint32(0, 0x06054b50, true);
  view.setUint16(4, 0, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, fileCount, true);
  view.setUint16(10, fileCount, true);
  view.setUint32(12, centralDirectorySize, true);
  view.setUint32(16, centralDirectoryOffset, true);
  view.setUint16(20, 0, true);

  return header;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }

  return output;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;

  for (const byte of bytes) {
    crc ^= byte;

    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\r?\n/g, '&#10;');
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
