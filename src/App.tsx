import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileText,
  FileUp,
  Plus,
  Loader2,
  Search,
  ShoppingBasket,
  Shuffle,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { APP_VERSION_LABEL } from './appVersion';
import { exportCatalogToCsvTexts, loadCatalogFromCsvTexts } from './data/catalog';
import { createLocalStore } from './data/localStore';
import { generateRandomWeeklyPlan } from './domain/autoPlanner';
import { addDays, formatDisplayDate, getWeekStart } from './domain/dates';
import {
  DESSERT_LABELS,
  DESSERT_MEAL_TYPES,
  MEAL_LABELS,
  MEAL_TYPES,
  buildShoppingListNote,
  buildShoppingList,
  buildWeeklyPlanCsv,
  buildWeeklyPlanXlsx,
  clearPlanSelections,
  createEmptyPlan,
  filterPlanSummaries,
  isRecipeAllowedForMeal,
  sanitizePlanForCatalog,
  setPlanGeneralNotes,
  setPlanPersonName,
  setSlotDessert,
  setSlotRecipe,
} from './domain/planner';
import type {
  Catalog,
  DessertType,
  MealType,
  PlanSummary,
  Recipe,
  RecipeIngredient,
  WeeklyPlan,
} from './types';

const GOOGLE_KEEP_CREATE_URL = 'https://keep.google.com/#create';
const KEEP_URL_MAX_LENGTH = 12000;

export default function App() {
  const [catalog, setCatalog] = useState<Catalog>({ recipes: [], ingredients: [] });
  const [plan, setPlan] = useState<WeeklyPlan>(() => createEmptyPlan(getWeekStart()));
  const [query, setQuery] = useState('');
  const [templateQuery, setTemplateQuery] = useState('');
  const [planSummaries, setPlanSummaries] = useState<readonly PlanSummary[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [activeRecipeId, setActiveRecipeId] = useState<string | null>(null);
  const [recipeDraft, setRecipeDraft] = useState<RecipeDraft>(() => createEmptyRecipeDraft());
  const [ingredientDraft, setIngredientDraft] = useState<IngredientDraft>(() =>
    createEmptyIngredientDraft(),
  );
  const [editingIngredientId, setEditingIngredientId] = useState<string | null>(null);
  const [status, setStatus] = useState('Cargando base de datos local');
  const [isBusy, setIsBusy] = useState(false);
  const [recipesFile, setRecipesFile] = useState<File | null>(null);
  const [ingredientsFile, setIngredientsFile] = useState<File | null>(null);
  const [breakfastsFile, setBreakfastsFile] = useState<File | null>(null);
  const [snacksFile, setSnacksFile] = useState<File | null>(null);
  const [isImportPanelCollapsed, setIsImportPanelCollapsed] = useState(false);
  const [isShoppingPanelCollapsed, setIsShoppingPanelCollapsed] = useState(false);
  const localStore = useMemo(() => createLocalStore(), []);

  useEffect(() => {
    let isCurrent = true;

    async function loadLocalData() {
      setIsBusy(true);

      try {
        const loadedCatalog = await localStore.loadCatalog();
        const loadedPlan =
          (await localStore.loadPlan(plan.weekStart)) ?? createEmptyPlan(plan.weekStart);
        const nextPlan = sanitizePlanForCatalog(loadedPlan, loadedCatalog);

        if (!isCurrent) {
          return;
        }

        setCatalog(loadedCatalog);
        setActiveRecipeId(loadedCatalog.recipes[0]?.id ?? null);
        setPlan(nextPlan);
        setSelectedTemplateId(nextPlan.id);
        setPlanSummaries(await localStore.listPlanTemplates());
        setStatus('Base de datos local lista');
      } catch (error) {
        if (isCurrent) {
          setStatus(readErrorMessage(error, 'No se pudo cargar la base local'));
        }
      } finally {
        if (isCurrent) {
          setIsBusy(false);
        }
      }
    }

    void loadLocalData();

    return () => {
      isCurrent = false;
    };
  }, [localStore, plan.weekStart]);

  const recipesById = useMemo(
    () => new Map(catalog.recipes.map((recipe) => [recipe.id, recipe])),
    [catalog.recipes],
  );

  const filteredRecipes = useMemo(() => {
    const normalizedQuery = normalizeSearchText(query);

    if (!normalizedQuery) {
      return catalog.recipes;
    }

    return catalog.recipes.filter((recipe) =>
      normalizeSearchText(
        `${recipe.name} ${recipe.category} ${formatAllowedMeals(recipe.allowedMealTypes)}`,
      ).includes(normalizedQuery),
    );
  }, [catalog.recipes, query]);

  const shoppingList = useMemo(() => buildShoppingList(plan, catalog), [catalog, plan]);
  const templateMatches = useMemo(
    () => filterPlanSummaries(planSummaries, templateQuery),
    [planSummaries, templateQuery],
  );
  const recipeCategories = useMemo(
    () => collectUniqueCategories(catalog.recipes.map((recipe) => recipe.category)),
    [catalog.recipes],
  );
  const ingredientCategories = useMemo(
    () => collectUniqueCategories(catalog.ingredients.map((ingredient) => ingredient.category)),
    [catalog.ingredients],
  );
  const activeRecipe = activeRecipeId ? (recipesById.get(activeRecipeId) ?? null) : null;
  const activeRecipeIngredients = useMemo(
    () => catalog.ingredients.filter((ingredient) => ingredient.recipeId === activeRecipeId),
    [activeRecipeId, catalog.ingredients],
  );

  useEffect(() => {
    if (!activeRecipe) {
      setRecipeDraft(createEmptyRecipeDraft());
      setIngredientDraft(createEmptyIngredientDraft());
      setEditingIngredientId(null);
      return;
    }

    setRecipeDraft({
      name: activeRecipe.name,
      category: activeRecipe.category,
      allowedMealTypes: [...activeRecipe.allowedMealTypes],
      servings: String(activeRecipe.servings),
    });
    setIngredientDraft(createEmptyIngredientDraft());
    setEditingIngredientId(null);
  }, [activeRecipe]);

  async function savePlan() {
    setIsBusy(true);

    try {
      await localStore.savePlan(plan);
      setSelectedTemplateId(plan.id);
      setPlanSummaries(await localStore.listPlanTemplates());
      setStatus('Plan guardado en la base de datos local');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo guardar en local'));
    } finally {
      setIsBusy(false);
    }
  }

  async function importCatalog() {
    if (!recipesFile || !ingredientsFile) {
      setStatus('Selecciona los CSV de recetas e ingredientes');
      return;
    }

    setIsBusy(true);

    try {
      const [recipesText, ingredientsText] = await Promise.all([
        recipesFile.text(),
        ingredientsFile.text(),
      ]);
      const extraRecipeTexts = await Promise.all(
        [breakfastsFile, snacksFile]
          .filter((file): file is File => Boolean(file))
          .map((file) => file.text()),
      );
      const nextCatalog = loadCatalogFromCsvTexts(recipesText, ingredientsText, extraRecipeTexts);
      const nextPlan = sanitizePlanForCatalog(plan, nextCatalog);

      await localStore.saveCatalog(nextCatalog);
      await localStore.savePlan(nextPlan);

      setCatalog(nextCatalog);
      setPlan(nextPlan);
      setActiveRecipeId(nextCatalog.recipes[0]?.id ?? null);
      setPlanSummaries(await localStore.listPlanTemplates());
      setStatus(`Catálogo importado: ${nextCatalog.recipes.length} recetas`);
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo importar el catálogo'));
    } finally {
      setIsBusy(false);
    }
  }

  async function exportCatalog() {
    if (catalog.recipes.length === 0 && catalog.ingredients.length === 0) {
      setStatus('No hay datos para exportar');
      return;
    }

    const { recipesText, ingredientsText, breakfastsText, snacksText } =
      exportCatalogToCsvTexts(catalog);
    const exportDate = new Date().toISOString().slice(0, 10);
    const recipesFilename = `recetas-${exportDate}.csv`;
    const ingredientsFilename = `ingredientes-${exportDate}.csv`;
    const breakfastsFilename = `desayunos-${exportDate}.csv`;
    const snacksFilename = `snacks-${exportDate}.csv`;

    try {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        await Promise.all([
          invoke<string>('save_html_report_to_downloads', {
            filename: recipesFilename,
            html: recipesText,
            openAfterSave: false,
          }),
          invoke<string>('save_html_report_to_downloads', {
            filename: ingredientsFilename,
            html: ingredientsText,
            openAfterSave: false,
          }),
          invoke<string>('save_html_report_to_downloads', {
            filename: breakfastsFilename,
            html: breakfastsText,
            openAfterSave: false,
          }),
          invoke<string>('save_html_report_to_downloads', {
            filename: snacksFilename,
            html: snacksText,
            openAfterSave: false,
          }),
        ]);
        setStatus('CSV exportados en Descargas');
        return;
      }

      downloadTextFile(recipesFilename, recipesText, 'text/csv;charset=utf-8');
      downloadTextFile(ingredientsFilename, ingredientsText, 'text/csv;charset=utf-8');
      downloadTextFile(breakfastsFilename, breakfastsText, 'text/csv;charset=utf-8');
      downloadTextFile(snacksFilename, snacksText, 'text/csv;charset=utf-8');
      setStatus('CSV exportados');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo exportar el catálogo'));
    }
  }

  async function changeWeek(weekStart: string) {
    setIsBusy(true);

    try {
      const nextPlan = sanitizePlanForCatalog(
        (await localStore.loadPlan(weekStart)) ?? createEmptyPlan(weekStart, plan.personName),
        catalog,
      );

      setPlan(nextPlan);
      setSelectedTemplateId(nextPlan.id);
      setStatus('Semana cargada desde local');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo cambiar de semana'));
    } finally {
      setIsBusy(false);
    }
  }

  async function loadTemplate(summary: PlanSummary) {
    setIsBusy(true);

    try {
      const template = await localStore.loadPlanTemplate(summary.id);

      if (!template) {
        setStatus('No se encontró la plantilla');
        return;
      }

      setPlan(sanitizePlanForCatalog(template, catalog));
      setSelectedTemplateId(summary.id);
      setStatus(`Plantilla cargada: ${summary.personName || 'Sin nombre'} - ${summary.weekStart}`);
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo cargar la plantilla'));
    } finally {
      setIsBusy(false);
    }
  }

  async function deleteTemplate(summary: PlanSummary) {
    setIsBusy(true);

    try {
      await localStore.deletePlanTemplate(summary.id);
      if (selectedTemplateId === summary.id) {
        setSelectedTemplateId(null);
      }
      setPlanSummaries(await localStore.listPlanTemplates());
      setStatus('Plantilla eliminada');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo eliminar la plantilla'));
    } finally {
      setIsBusy(false);
    }
  }

  function changePersonName(personName: string) {
    setPlan((currentPlan) => setPlanPersonName(currentPlan, personName));
  }

  function changeGeneralNotes(generalNotes: string) {
    setPlan((currentPlan) => {
      const nextPlan = setPlanGeneralNotes(currentPlan, generalNotes);
      void localStore.savePlan(nextPlan);
      return nextPlan;
    });
  }

  async function persistCatalog(nextCatalog: Catalog) {
    const nextPlan = sanitizePlanForCatalog(plan, nextCatalog);

    setCatalog(nextCatalog);
    setPlan(nextPlan);
    await localStore.saveCatalog(nextCatalog);
    await localStore.savePlan(nextPlan);
    setPlanSummaries(await localStore.listPlanTemplates());
  }

  function startNewRecipe() {
    setActiveRecipeId(null);
    setRecipeDraft(createEmptyRecipeDraft());
    setIngredientDraft(createEmptyIngredientDraft());
    setEditingIngredientId(null);
    setStatus('Nueva receta lista para rellenar');
  }

  async function saveRecipeDraft() {
    const name = recipeDraft.name.trim();

    if (!name) {
      setStatus('Indica el nombre de la receta');
      return;
    }

    const servings = Number(recipeDraft.servings);
    const nextRecipe: Recipe = {
      id: activeRecipe?.id ?? `custom-${Date.now()}`,
      name,
      category: recipeDraft.category.trim(),
      allowedMealTypes:
        recipeDraft.allowedMealTypes.length > 0
          ? recipeDraft.allowedMealTypes
          : ['lunch', 'dinner'],
      servings: Number.isFinite(servings) && servings > 0 ? servings : 1,
    };
    const nextCatalog: Catalog = activeRecipe
      ? {
          recipes: catalog.recipes.map((recipe) =>
            recipe.id === activeRecipe.id ? nextRecipe : recipe,
          ),
          ingredients: catalog.ingredients.map((ingredient) =>
            ingredient.recipeId === activeRecipe.id
              ? { ...ingredient, recipeName: nextRecipe.name }
              : ingredient,
          ),
        }
      : { ...catalog, recipes: [...catalog.recipes, nextRecipe] };

    await persistCatalog(nextCatalog);
    setSelectedTemplateId(null);
    setActiveRecipeId(nextRecipe.id);
    setStatus(activeRecipe ? 'Receta actualizada' : 'Receta añadida');
  }

  async function deleteActiveRecipe() {
    if (!activeRecipe || !window.confirm(`Eliminar ${activeRecipe.name}`)) {
      return;
    }

    await persistCatalog({
      recipes: catalog.recipes.filter((recipe) => recipe.id !== activeRecipe.id),
      ingredients: catalog.ingredients.filter(
        (ingredient) => ingredient.recipeId !== activeRecipe.id,
      ),
    });
    setActiveRecipeId(null);
    setRecipeDraft(createEmptyRecipeDraft());
    setIngredientDraft(createEmptyIngredientDraft());
    setEditingIngredientId(null);
    setStatus('Receta eliminada');
  }

  function updateRecipeMealType(mealType: MealType, isEnabled: boolean) {
    setRecipeDraft((currentDraft) => ({
      ...currentDraft,
      allowedMealTypes: isEnabled
        ? [...new Set([...currentDraft.allowedMealTypes, mealType])]
        : currentDraft.allowedMealTypes.filter((currentMealType) => currentMealType !== mealType),
    }));
  }

  function startNewIngredient() {
    if (!activeRecipe) {
      setStatus('Guarda o selecciona una receta antes de añadir ingredientes');
      return;
    }

    setIngredientDraft(createEmptyIngredientDraft());
    setEditingIngredientId(null);
    setStatus('Nuevo ingrediente listo para rellenar');
  }

  function startEditIngredient(ingredient: RecipeIngredient) {
    setIngredientDraft({
      ingredientName: ingredient.ingredientName,
      category: ingredient.category,
      quantity: String(ingredient.quantity),
      unit: ingredient.unit,
    });
    setEditingIngredientId(ingredient.ingredientId);
  }

  async function saveIngredientDraft() {
    if (!activeRecipe) {
      setStatus('Guarda o selecciona una receta antes de añadir ingredientes');
      return;
    }

    const ingredientName = ingredientDraft.ingredientName.trim();

    if (!ingredientName) {
      setStatus('Indica el nombre del ingrediente');
      return;
    }

    const quantity = Number(ingredientDraft.quantity);
    const nextIngredient: RecipeIngredient = {
      recipeId: activeRecipe.id,
      recipeName: activeRecipe.name,
      ingredientId: editingIngredientId ?? `custom-ing-${Date.now()}`,
      ingredientName,
      category: ingredientDraft.category.trim(),
      quantity: Number.isFinite(quantity) && quantity >= 0 ? quantity : 0,
      unit: ingredientDraft.unit.trim(),
    };
    const nextIngredients = editingIngredientId
      ? catalog.ingredients.map((ingredient) =>
          ingredient.recipeId === activeRecipe.id && ingredient.ingredientId === editingIngredientId
            ? nextIngredient
            : ingredient,
        )
      : [...catalog.ingredients, nextIngredient];

    await persistCatalog({ ...catalog, ingredients: nextIngredients });
    setIngredientDraft(createEmptyIngredientDraft());
    setEditingIngredientId(null);
    setStatus(editingIngredientId ? 'Ingrediente actualizado' : 'Ingrediente añadido');
  }

  async function deleteIngredient(ingredient: RecipeIngredient) {
    if (!window.confirm(`Eliminar ${ingredient.ingredientName}`)) {
      return;
    }

    await persistCatalog({
      ...catalog,
      ingredients: catalog.ingredients.filter(
        (currentIngredient) =>
          currentIngredient.recipeId !== ingredient.recipeId ||
          currentIngredient.ingredientId !== ingredient.ingredientId,
      ),
    });
    setIngredientDraft(createEmptyIngredientDraft());
    setEditingIngredientId(null);
    setStatus('Ingrediente eliminado');
  }

  function assignRecipe(date: string, mealType: MealType, recipeId: string | null) {
    setPlan((currentPlan) => {
      const recipe = recipeId ? recipesById.get(recipeId) : null;

      if (recipe && !isRecipeAllowedForMeal(recipe, mealType)) {
        setStatus(`${recipe.name} no está configurada para ${MEAL_LABELS[mealType].toLowerCase()}`);
        return currentPlan;
      }

      const nextPlan = setSlotRecipe(currentPlan, date, mealType, recipeId);
      void localStore.savePlan(nextPlan);
      return nextPlan;
    });
  }

  function assignDessert(date: string, mealType: MealType, dessert: DessertType) {
    setPlan((currentPlan) => {
      const nextPlan = setSlotDessert(currentPlan, date, mealType, dessert);
      void localStore.savePlan(nextPlan);
      return nextPlan;
    });
  }

  function fillWeekRandomly() {
    if (catalog.recipes.length === 0) {
      setStatus('No hay recetas cargadas para generar el plan');
      return;
    }

    const nextPlan = generateRandomWeeklyPlan(createEmptyPlan(plan.weekStart), catalog);
    void localStore.savePlan(nextPlan);
    setPlan(nextPlan);
    setStatus('Semana rellenada aleatoriamente con recomendaciones de consumo');
  }

  async function clearVisiblePlan() {
    const nextPlan = clearPlanSelections(plan);

    setPlan(nextPlan);
    setSelectedTemplateId(null);
    setIsBusy(true);

    try {
      await localStore.savePlan(nextPlan);
      setPlanSummaries(await localStore.listPlanTemplates());
      setStatus('Planificación borrada de la pantalla');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo borrar la planificación'));
    } finally {
      setIsBusy(false);
    }
  }

  async function openShoppingListInKeep() {
    const noteContent = buildShoppingListNote(shoppingList, plan.weekStart);
    const keepUrl = buildGoogleKeepCreateUrl(noteContent);

    await copyTextToClipboard(noteContent);

    try {
      if (isTauriRuntime()) {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(keepUrl);
      } else {
        window.open(keepUrl, '_blank', 'noopener,noreferrer');
      }

      setStatus('Lista de la compra copiada y Google Keep abierto');
    } catch {
      window.open(keepUrl, '_blank', 'noopener,noreferrer');
      setStatus('Lista de la compra copiada. Abre Google Keep manualmente si no se abrió');
    }
  }

  async function exportPlanPdf() {
    const title = formatPlanTitle(plan.personName);

    try {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        const path = await invoke<string>('save_html_report_to_downloads', {
          filename: `planificador-comidas-${plan.weekStart}.html`,
          html: createPrintablePlanHtml(title),
          openAfterSave: true,
        });

        setStatus(`Plantilla HTML abierta: ${path}`);
        return;
      }

      printPlanTemplate(title);
      setStatus('Plantilla PDF preparada. Usa Guardar como PDF en el diálogo de impresión');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo preparar la impresión'));
    }
  }

  async function exportPlanCsv() {
    const filename = `menu-semanal-${plan.weekStart}.csv`;
    const csvText = buildWeeklyPlanCsv(plan, catalog);

    try {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke<string>('save_html_report_to_downloads', {
          filename,
          html: csvText,
          openAfterSave: false,
        });
        setStatus('Menú semanal exportado en CSV en Descargas');
        return;
      }

      downloadTextFile(filename, csvText, 'text/csv;charset=utf-8');
      setStatus('Menú semanal exportado en CSV');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo exportar el menú semanal'));
    }
  }

  async function exportPlanExcel() {
    const filename = `menu-semanal-${plan.weekStart}.xlsx`;
    const xlsxBytes = buildWeeklyPlanXlsx(plan, catalog);

    try {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke<string>('save_pdf_to_downloads', {
          filename,
          bytes: Array.from(xlsxBytes),
          openAfterSave: false,
        });
        setStatus('Menú semanal exportado en XLSX en Descargas');
        return;
      }

      downloadBinaryFile(
        filename,
        xlsxBytes,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      setStatus('Menú semanal exportado en XLSX');
    } catch (error) {
      setStatus(readErrorMessage(error, 'No se pudo exportar el menú semanal en XLSX'));
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="app-title-row">
            <h1>{formatPlanTitle(plan.personName)}</h1>
            <span className="version-badge">{APP_VERSION_LABEL}</span>
          </div>
          <p>{status}</p>
        </div>
        <div className="topbar-actions">
          <label className="week-control person-control">
            <User size={18} aria-hidden="true" />
            <span>Persona</span>
            <input
              placeholder="Nombre completo"
              value={plan.personName}
              onChange={(event) => changePersonName(event.target.value)}
              onBlur={savePlan}
            />
          </label>
          <label className="week-control">
            <CalendarDays size={18} aria-hidden="true" />
            <span>Semana</span>
            <input
              type="date"
              value={plan.weekStart}
              onChange={(event) => changeWeek(event.target.value)}
            />
          </label>
          <button className="secondary-button" disabled>
            {isBusy ? <Loader2 className="spin" size={17} /> : <Database size={17} />}
            Local
          </button>
          <button className="secondary-button" onClick={exportPlanPdf}>
            <FileText size={17} />
            Exportar PDF
          </button>
          <button className="secondary-button" onClick={exportPlanCsv}>
            <Download size={17} />
            Exportar CSV
          </button>
          <button className="secondary-button" onClick={exportPlanExcel}>
            <FileText size={17} />
            Exportar Excel
          </button>
          <button className="primary-button" onClick={savePlan} disabled={isBusy}>
            <Check size={17} />
            Guardar
          </button>
        </div>
      </header>

      <section
        className={[
          'workspace',
          isImportPanelCollapsed ? 'import-collapsed' : '',
          isShoppingPanelCollapsed ? 'shopping-collapsed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label="Planificador semanal"
      >
        <aside className="left-column">
          <div className="panel recipes-panel">
            <div className="panel-heading catalog-heading">
              <h2>Catálogo</h2>
              <button
                className="icon-button"
                type="button"
                onClick={() => setIsImportPanelCollapsed((currentValue) => !currentValue)}
                aria-label={isImportPanelCollapsed ? 'Mostrar catálogo' : 'Ocultar catálogo'}
              >
                {isImportPanelCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
              </button>
            </div>
            {!isImportPanelCollapsed ? (
              <div className="catalog-editor">
                <div className="panel-heading compact-heading">
                  <span>Edición</span>
                  <button className="mini-button" type="button" onClick={startNewRecipe}>
                    <Plus size={14} />
                    Receta
                  </button>
                </div>
                <div className="catalog-form">
                  <input
                    placeholder="Nombre de receta"
                    value={recipeDraft.name}
                    onChange={(event) =>
                      setRecipeDraft((currentDraft) => ({
                        ...currentDraft,
                        name: event.target.value,
                      }))
                    }
                  />
                  <CategorySelector
                    label="Categoría de receta"
                    options={recipeCategories}
                    value={recipeDraft.category}
                    onChange={(category) =>
                      setRecipeDraft((currentDraft) => ({
                        ...currentDraft,
                        category,
                      }))
                    }
                  />
                  <input
                    inputMode="decimal"
                    placeholder="Raciones"
                    value={recipeDraft.servings}
                    onChange={(event) =>
                      setRecipeDraft((currentDraft) => ({
                        ...currentDraft,
                        servings: event.target.value,
                      }))
                    }
                  />
                  <div className="meal-type-checks" aria-label="Tipos de comida">
                    {MEAL_TYPES.map((mealType) => (
                      <label key={mealType}>
                        <input
                          type="checkbox"
                          checked={recipeDraft.allowedMealTypes.includes(mealType)}
                          onChange={(event) => updateRecipeMealType(mealType, event.target.checked)}
                        />
                        <span>{MEAL_LABELS[mealType]}</span>
                      </label>
                    ))}
                  </div>
                  <div className="inline-actions">
                    <button className="mini-button" type="button" onClick={saveRecipeDraft}>
                      <Check size={14} />
                      Guardar receta
                    </button>
                    {activeRecipe ? (
                      <button
                        className="mini-button danger-button"
                        type="button"
                        onClick={deleteActiveRecipe}
                      >
                        <Trash2 size={14} />
                        Eliminar
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="panel-heading compact-heading">
                  <h2>Ingredientes</h2>
                  <button className="mini-button" type="button" onClick={startNewIngredient}>
                    <Plus size={14} />
                    Añadir
                  </button>
                </div>
                <div className="catalog-form ingredient-form">
                  <input
                    placeholder="Ingrediente"
                    value={ingredientDraft.ingredientName}
                    disabled={!activeRecipe}
                    onChange={(event) =>
                      setIngredientDraft((currentDraft) => ({
                        ...currentDraft,
                        ingredientName: event.target.value,
                      }))
                    }
                  />
                  <CategorySelector
                    label="Categoría de ingrediente"
                    options={ingredientCategories}
                    value={ingredientDraft.category}
                    disabled={!activeRecipe}
                    onChange={(category) =>
                      setIngredientDraft((currentDraft) => ({
                        ...currentDraft,
                        category,
                      }))
                    }
                  />
                  <div className="ingredient-measure-fields">
                    <input
                      inputMode="decimal"
                      placeholder="Cantidad"
                      value={ingredientDraft.quantity}
                      disabled={!activeRecipe}
                      onChange={(event) =>
                        setIngredientDraft((currentDraft) => ({
                          ...currentDraft,
                          quantity: event.target.value,
                        }))
                      }
                    />
                    <input
                      placeholder="Unidad"
                      value={ingredientDraft.unit}
                      disabled={!activeRecipe}
                      onChange={(event) =>
                        setIngredientDraft((currentDraft) => ({
                          ...currentDraft,
                          unit: event.target.value,
                        }))
                      }
                    />
                  </div>
                  <button
                    className="mini-button"
                    type="button"
                    onClick={saveIngredientDraft}
                    disabled={!activeRecipe}
                  >
                    <Check size={14} />
                    {editingIngredientId ? 'Guardar cambios' : 'Guardar ingrediente'}
                  </button>
                </div>
                <div className="ingredient-editor-list">
                  {activeRecipe ? (
                    activeRecipeIngredients.map((ingredient) => (
                      <div
                        className={
                          editingIngredientId === ingredient.ingredientId
                            ? 'ingredient-editor-item selected'
                            : 'ingredient-editor-item'
                        }
                        key={`${ingredient.recipeId}-${ingredient.ingredientId}`}
                      >
                        <span>{ingredient.ingredientName}</span>
                        <small>
                          {formatShoppingQuantity(ingredient.quantity, ingredient.unit)} ·{' '}
                          {ingredient.category || 'Sin categoría'}
                        </small>
                        <div className="inline-actions">
                          <button
                            className="mini-button"
                            type="button"
                            onClick={() => startEditIngredient(ingredient)}
                          >
                            Editar
                          </button>
                          <button
                            className="mini-button danger-button"
                            type="button"
                            onClick={() => deleteIngredient(ingredient)}
                          >
                            Eliminar
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <small>Selecciona o guarda una receta para ver sus ingredientes.</small>
                  )}
                </div>
              </div>
            ) : null}
          </div>
          {!isImportPanelCollapsed ? (
            <div className="panel data-panel">
              <div className="panel-heading data-heading">
                <h2>Datos</h2>
              </div>
              <div className="import-controls">
                <label className="file-control">
                  Recetas
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => setRecipesFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="file-control">
                  Ingredientes
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => setIngredientsFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="file-control">
                  Desayunos
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => setBreakfastsFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="file-control">
                  Snacks
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => setSnacksFile(event.target.files?.[0] ?? null)}
                  />
                </label>
                <div className="data-actions">
                  <button
                    className="secondary-button import-button"
                    type="button"
                    onClick={importCatalog}
                    disabled={isBusy || !recipesFile || !ingredientsFile}
                  >
                    <FileUp size={16} />
                    Importar CSV
                  </button>
                  <button
                    className="secondary-button import-button"
                    type="button"
                    onClick={exportCatalog}
                    disabled={
                      isBusy || (catalog.recipes.length === 0 && catalog.ingredients.length === 0)
                    }
                  >
                    <Download size={16} />
                    Exportar CSV
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </aside>

        <section className="planner-panel">
          <div className="template-search-panel">
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <input
                placeholder="Buscar plantillas por fecha o persona"
                value={templateQuery}
                onChange={(event) => setTemplateQuery(event.target.value)}
              />
            </label>
            <div className="template-list">
              {templateMatches.slice(0, 8).map((summary) => (
                <div
                  className={
                    selectedTemplateId === summary.id ? 'template-chip selected' : 'template-chip'
                  }
                  key={summary.id}
                >
                  <button
                    className="template-load-button"
                    type="button"
                    onClick={() => loadTemplate(summary)}
                  >
                    <span>{summary.personName || 'Sin nombre'}</span>
                    <small>{formatDisplayDate(summary.weekStart)}</small>
                  </button>
                  <button
                    className="template-delete-button"
                    type="button"
                    onClick={() => deleteTemplate(summary)}
                    aria-label={`Eliminar plantilla ${summary.personName || 'Sin nombre'} ${formatDisplayDate(summary.weekStart)}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="recipe-search-panel">
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <input
                placeholder="Buscar por receta, categoría o tipo de comida"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="recipe-list">
              {filteredRecipes.map((recipe) => (
                <button
                  key={recipe.id}
                  className={recipe.id === activeRecipeId ? 'recipe-card selected' : 'recipe-card'}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'copy';
                    event.dataTransfer.setData('text/plain', recipe.id);
                  }}
                  onClick={() => setActiveRecipeId(recipe.id)}
                >
                  <span>{recipe.name}</span>
                  <small>
                    {recipe.category} · {recipe.servings} raciones ·{' '}
                    {formatAllowedMeals(recipe.allowedMealTypes)}
                  </small>
                </button>
              ))}
            </div>
          </div>
          <div className="panel-heading">
            <h2>Menú semanal</h2>
            <div className="planner-heading-actions">
              <span>Última edición {new Date(plan.updatedAt).toLocaleString('es-ES')}</span>
              <button className="secondary-button compact-button" onClick={fillWeekRandomly}>
                <Shuffle size={16} />
                Rellenar semana
              </button>
              <button
                className="secondary-button compact-button danger-button"
                type="button"
                onClick={clearVisiblePlan}
              >
                <Trash2 size={16} />
                Borrar pantalla
              </button>
            </div>
          </div>
          <div className="week-grid">
            {Array.from({ length: 7 }).map((_, dayIndex) => {
              const date = addDays(plan.weekStart, dayIndex);

              return (
                <article className="day-column" key={date}>
                  <header>
                    <strong>
                      {new Intl.DateTimeFormat('es-ES', { weekday: 'short' }).format(
                        new Date(`${date}T00:00:00.000Z`),
                      )}
                    </strong>
                    <span>{formatDisplayDate(date)}</span>
                  </header>
                  {MEAL_TYPES.map((mealType) => (
                    <MealSlotCard
                      key={`${date}-${mealType}`}
                      date={date}
                      mealType={mealType}
                      recipes={catalog.recipes}
                      selectedRecipe={readSlotRecipe(plan, recipesById, date, mealType)}
                      selectedDessert={readSlotDessert(plan, date, mealType)}
                      activeRecipeId={activeRecipeId}
                      activeRecipe={
                        activeRecipeId ? (recipesById.get(activeRecipeId) ?? null) : null
                      }
                      onAssign={assignRecipe}
                      onDessertAssign={assignDessert}
                    />
                  ))}
                </article>
              );
            })}
          </div>
          <label className="general-notes-field">
            <span>Notas Generales</span>
            <textarea
              value={plan.generalNotes}
              onChange={(event) => changeGeneralNotes(event.target.value)}
              placeholder="Anotaciones y comentarios sobre la planificación"
              rows={4}
            />
          </label>
        </section>

        <aside className="panel shopping-panel">
          <div className="panel-heading">
            <h2>Compra</h2>
            <button
              className="icon-button"
              type="button"
              onClick={() => setIsShoppingPanelCollapsed((currentValue) => !currentValue)}
              aria-label={isShoppingPanelCollapsed ? 'Mostrar compra' : 'Ocultar compra'}
            >
              {isShoppingPanelCollapsed ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
            </button>
          </div>
          {!isShoppingPanelCollapsed ? (
            <>
              <div className="shopping-header">
                <ShoppingBasket size={20} aria-hidden="true" />
                <p>{shoppingList.length} ingredientes planificados.</p>
              </div>
              <button
                className="primary-button shopping-note-button"
                onClick={openShoppingListInKeep}
                disabled={shoppingList.length === 0}
              >
                <ShoppingBasket size={17} />
                Lista de la Compra
              </button>
              <ul className="shopping-list">
                {shoppingList.map((item) => (
                  <li key={item.ingredientId}>
                    <div>
                      <strong>{item.ingredientName}</strong>
                      <ShoppingItemDetail category={item.category} recipeNames={item.recipeNames} />
                    </div>
                    <span>{formatShoppingQuantity(item.quantity, item.unit)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </aside>
      </section>

      <section
        className={plan.generalNotes.trim() ? 'print-export has-notes' : 'print-export'}
        aria-label="Exportación PDF"
      >
        <h1>{formatPlanTitle(plan.personName)}</h1>
        <p>
          Semana del {formatPrintHeaderDate(plan.weekStart)} al{' '}
          {formatPrintHeaderDate(addDays(plan.weekStart, 6))}
        </p>
        <table>
          <colgroup>
            <col className="print-day-column" style={{ width: '20mm' }} />
            {MEAL_TYPES.map((mealType) => (
              <col
                className={
                  mealType === 'lunch' || mealType === 'dinner'
                    ? 'print-meal-column print-main-meal-column'
                    : mealType === 'morningSnack'
                      ? 'print-meal-column print-aperitif-column'
                      : 'print-meal-column print-light-meal-column'
                }
                key={mealType}
                style={{
                  width:
                    mealType === 'lunch' || mealType === 'dinner'
                      ? '60.6mm'
                      : mealType === 'morningSnack'
                        ? '46mm'
                        : '48.5mm',
                }}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="print-day-header">Día</th>
              {MEAL_TYPES.map((mealType) => (
                <th
                  className={
                    mealType === 'lunch' || mealType === 'dinner'
                      ? 'print-main-meal-header'
                      : mealType === 'morningSnack'
                        ? 'print-aperitif-header'
                        : 'print-light-meal-header'
                  }
                  key={mealType}
                >
                  {MEAL_LABELS[mealType]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 7 }).map((_, dayIndex) => {
              const date = addDays(plan.weekStart, dayIndex);

              return (
                <tr key={date}>
                  <th>
                    {new Intl.DateTimeFormat('es-ES', { weekday: 'long' }).format(
                      new Date(`${date}T00:00:00.000Z`),
                    )}
                    <span>{formatDisplayDate(date)}</span>
                  </th>
                  {MEAL_TYPES.map((mealType) => (
                    <td key={`${date}-${mealType}`}>
                      {formatPrintSlot(plan, recipesById, date, mealType)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {plan.generalNotes.trim() ? (
          <div className="print-notes">
            <strong>Notas Generales:</strong> {plan.generalNotes.trim()}
          </div>
        ) : null}
      </section>
    </main>
  );
}

interface CategorySelectorProps {
  readonly label: string;
  readonly options: readonly string[];
  readonly value: string;
  readonly disabled?: boolean;
  readonly onChange: (category: string) => void;
}

function CategorySelector({
  label,
  options,
  value,
  disabled = false,
  onChange,
}: CategorySelectorProps) {
  const selectedValue = options.includes(value) ? value : '';

  return (
    <div className="category-selector">
      <select
        aria-label={`${label}: existente`}
        value={selectedValue}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onWheel={(event) => {
          event.preventDefault();
          event.currentTarget.blur();
        }}
      >
        <option value="">Categoría existente</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <input
        aria-label={`${label}: nueva`}
        placeholder="Nueva categoría"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

interface MealSlotCardProps {
  readonly date: string;
  readonly mealType: MealType;
  readonly recipes: readonly Recipe[];
  readonly selectedRecipe: Recipe | null;
  readonly selectedDessert: DessertType | null;
  readonly activeRecipeId: string | null;
  readonly activeRecipe: Recipe | null;
  readonly onAssign: (date: string, mealType: MealType, recipeId: string | null) => void;
  readonly onDessertAssign: (date: string, mealType: MealType, dessert: DessertType) => void;
}

function MealSlotCard({
  date,
  mealType,
  recipes,
  selectedRecipe,
  selectedDessert,
  activeRecipeId,
  activeRecipe,
  onAssign,
  onDessertAssign,
}: MealSlotCardProps) {
  const [mealQuery, setMealQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const allowedRecipes = recipes.filter((recipe) => isRecipeAllowedForMeal(recipe, mealType));
  const canAssignActiveRecipe = Boolean(
    activeRecipeId && activeRecipe && isRecipeAllowedForMeal(activeRecipe, mealType),
  );
  const canSelectDessert = DESSERT_MEAL_TYPES.includes(mealType);
  const shouldUseRecipeSearch = mealType === 'lunch' || mealType === 'dinner';
  const filteredMealRecipes = filterMealRecipes(allowedRecipes, mealQuery).slice(0, 24);

  return (
    <div
      className={isDragOver ? 'meal-slot drag-over' : 'meal-slot'}
      data-date={date}
      data-meal-type={mealType}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragOver(false);
        const recipeId = event.dataTransfer.getData('text/plain');
        if (recipeId) {
          onAssign(date, mealType, recipeId);
        }
      }}
    >
      <div className="meal-slot-header">
        <span>{MEAL_LABELS[mealType]}</span>
        <button
          className="mini-button"
          disabled={!canAssignActiveRecipe}
          onClick={() => onAssign(date, mealType, activeRecipeId)}
        >
          Asignar
        </button>
      </div>
      <p className={selectedRecipe ? 'selected-recipe-name' : 'selected-recipe-name empty'}>
        {selectedRecipe?.name ?? 'Sin receta asignada'}
      </p>
      {shouldUseRecipeSearch ? (
        <>
          <button
            className="meal-search-button"
            type="button"
            onClick={() => setIsSearchOpen(true)}
          >
            <Search size={15} />
            Buscar {MEAL_LABELS[mealType].toLowerCase()}
          </button>
          {isSearchOpen ? (
            <div className="meal-search-backdrop" role="presentation">
              <div
                className="meal-search-dialog"
                role="dialog"
                aria-modal="true"
                aria-label={`Buscar ${MEAL_LABELS[mealType].toLowerCase()} ${date}`}
              >
                <div className="meal-search-dialog-header">
                  <div>
                    <strong>Buscar {MEAL_LABELS[mealType].toLowerCase()}</strong>
                    <small>{formatDisplayDate(date)}</small>
                  </div>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => setIsSearchOpen(false)}
                    aria-label="Cerrar buscador"
                  >
                    <X size={17} />
                  </button>
                </div>
                <div className="meal-search">
                  <input
                    autoFocus
                    aria-label={`Buscar ${MEAL_LABELS[mealType].toLowerCase()} ${date}`}
                    placeholder={`Buscar ${MEAL_LABELS[mealType].toLowerCase()}`}
                    value={mealQuery}
                    onChange={(event) => setMealQuery(event.target.value)}
                  />
                  <div className="meal-search-results popup-results">
                    {selectedRecipe ? (
                      <button
                        type="button"
                        className="meal-result clear"
                        onClick={() => {
                          onAssign(date, mealType, null);
                          setIsSearchOpen(false);
                          setMealQuery('');
                        }}
                      >
                        Quitar receta
                      </button>
                    ) : null}
                    {filteredMealRecipes.map((recipe) => (
                      <button
                        key={recipe.id}
                        type="button"
                        className={
                          selectedRecipe?.id === recipe.id ? 'meal-result selected' : 'meal-result'
                        }
                        onClick={() => {
                          onAssign(date, mealType, recipe.id);
                          setIsSearchOpen(false);
                          setMealQuery('');
                        }}
                      >
                        <span>{recipe.name}</span>
                        <small>{recipe.category}</small>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <select
          aria-label={`${MEAL_LABELS[mealType]} ${date}`}
          value={selectedRecipe?.id ?? ''}
          onChange={(event) => onAssign(date, mealType, event.target.value || null)}
          onWheel={(event) => {
            event.preventDefault();
            event.currentTarget.blur();
          }}
        >
          <option value="">Sin receta</option>
          {allowedRecipes.map((recipe) => (
            <option key={recipe.id} value={recipe.id}>
              {recipe.name}
            </option>
          ))}
        </select>
      )}
      {canSelectDessert ? (
        <div className="dessert-toggle" aria-label={`Postre ${MEAL_LABELS[mealType]} ${date}`}>
          {Object.entries(DESSERT_LABELS).map(([dessert, label]) => (
            <button
              key={dessert}
              className={selectedDessert === dessert ? 'dessert-button selected' : 'dessert-button'}
              type="button"
              onClick={() => onDessertAssign(date, mealType, dessert as DessertType)}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function readSlotRecipe(
  plan: WeeklyPlan,
  recipesById: ReadonlyMap<string, Recipe>,
  date: string,
  mealType: MealType,
): Recipe | null {
  const recipeId =
    plan.slots.find((slot) => slot.date === date && slot.mealType === mealType)?.recipeId ?? null;

  return recipeId ? (recipesById.get(recipeId) ?? null) : null;
}

function readSlotDessert(plan: WeeklyPlan, date: string, mealType: MealType): DessertType | null {
  return (
    plan.slots.find((slot) => slot.date === date && slot.mealType === mealType)?.dessert ?? null
  );
}

function formatPrintSlot(
  plan: WeeklyPlan,
  recipesById: ReadonlyMap<string, Recipe>,
  date: string,
  mealType: MealType,
): string {
  const slot = plan.slots.find(
    (candidate) => candidate.date === date && candidate.mealType === mealType,
  );
  const recipeName = slot?.recipeId ? recipesById.get(slot.recipeId)?.name : null;

  if (!recipeName) {
    return '';
  }

  if (!slot?.dessert || !DESSERT_MEAL_TYPES.includes(mealType)) {
    return recipeName;
  }

  return `${recipeName}\nPostre: ${DESSERT_LABELS[slot.dessert]}`;
}

function buildGoogleKeepCreateUrl(noteContent: string): string {
  const url = `${GOOGLE_KEEP_CREATE_URL}?title=${encodeURIComponent(
    'Lista de la Compra',
  )}&text=${encodeURIComponent(noteContent)}`;

  return url.length <= KEEP_URL_MAX_LENGTH ? url : GOOGLE_KEEP_CREATE_URL;
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (!navigator.clipboard) {
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return;
  }
}

function formatPrintHeaderDate(dateIso: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${dateIso}T00:00:00.000Z`));
}

function formatAllowedMeals(mealTypes: readonly MealType[]): string {
  if (!mealTypes || mealTypes.length === 0 || mealTypes.length === MEAL_TYPES.length) {
    return 'Todo el día';
  }

  return mealTypes.map((mealType) => MEAL_LABELS[mealType]).join(', ');
}

function filterMealRecipes(recipes: readonly Recipe[], query: string): readonly Recipe[] {
  const normalizedQuery = normalizeSearchText(query);

  if (!normalizedQuery) {
    return recipes;
  }

  return recipes.filter((recipe) =>
    normalizeSearchText(`${recipe.name} ${recipe.category}`).includes(normalizedQuery),
  );
}

function collectUniqueCategories(categories: readonly string[]): readonly string[] {
  return Array.from(new Set(categories.map((category) => category.trim()).filter(Boolean))).sort(
    (firstCategory, secondCategory) => firstCategory.localeCompare(secondCategory, 'es'),
  );
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface RecipeDraft {
  readonly name: string;
  readonly category: string;
  readonly allowedMealTypes: readonly MealType[];
  readonly servings: string;
}

interface IngredientDraft {
  readonly ingredientName: string;
  readonly category: string;
  readonly quantity: string;
  readonly unit: string;
}

function createEmptyRecipeDraft(): RecipeDraft {
  return { name: '', category: '', allowedMealTypes: ['lunch', 'dinner'], servings: '1' };
}

function createEmptyIngredientDraft(): IngredientDraft {
  return { ingredientName: '', category: '', quantity: '1', unit: 'g' };
}

function printPlanTemplate(title: string): void {
  const html = createPrintablePlanHtml(title);
  const printWindow = window.open('', '_blank', 'width=1100,height=800');

  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    window.setTimeout(() => {
      printWindow.focus();
      printWindow.print();
    }, 250);
    return;
  }

  printFromIframe(html);
}

function createPrintablePlanHtml(title: string): string {
  const template = document.querySelector<HTMLElement>('.print-export');

  if (!template) {
    throw new Error('No se encontró la plantilla de impresión');
  }

  return buildPrintableHtml(title, template.outerHTML);
}

function buildPrintableHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { margin: 6mm; size: A4 landscape; }
  * { box-sizing: border-box; }
  html, body { background: #ffffff !important; color: #111827 !important; margin: 0; padding: 0; }
  .print-export {
    --print-cell-padding: 1.35mm;
    --print-font-size: 9.2pt;
    --print-subtitle-size: 10pt;
    --print-title-size: 16pt;
    color: #111827;
    display: block !important;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    height: 190mm;
    overflow: hidden;
    page-break-after: avoid;
    page-break-inside: avoid;
  }
  .print-export h1 { font-size: var(--print-title-size); line-height: 1.1; margin: 0 0 2mm; }
  .print-export p { color: #4b5563; font-size: var(--print-subtitle-size); line-height: 1.15; margin: 0 0 3mm; }
  .print-export table { border-collapse: collapse; height: 170mm; table-layout: fixed; width: 285mm; }
  .print-export .print-day-column { width: 20mm !important; }
  .print-export .print-light-meal-column { width: 48.5mm !important; }
  .print-export .print-aperitif-column { width: 46mm !important; }
  .print-export .print-main-meal-column { width: 60.6mm !important; }
  .print-export .print-day-header { width: 20mm !important; }
  .print-export .print-light-meal-header { width: 48.5mm !important; }
  .print-export .print-aperitif-header { width: 46mm !important; }
  .print-export .print-main-meal-header { width: 60.6mm !important; }
  .print-export th, .print-export td {
    border: 1px solid #9ca3af;
    font-size: var(--print-font-size);
    line-height: 1.12;
    overflow-wrap: anywhere;
    padding: var(--print-cell-padding);
    text-align: left;
    vertical-align: top;
    white-space: pre-line;
    word-break: normal;
  }
  .print-export thead th { background: #1f4e78 !important; color: #ffffff !important; font-weight: 800 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-export tbody th { background: #f3f4f6 !important; text-transform: capitalize; width: 20mm !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-export tbody th span { color: #4b5563 !important; display: block; font-size: 8.2pt; font-weight: 600; margin-top: 1mm; }
  .print-export .print-notes { border: 1px solid #9ca3af; font-size: var(--print-font-size); line-height: 1.18; margin-top: 2mm; max-height: 12mm; overflow: hidden; padding: 1.2mm; white-space: pre-line; }
  .print-export .print-notes strong { font-weight: 800; }
  @media print {
    .print-export { display: block !important; }
    .print-export.has-notes table { height: 156mm !important; }
    .print-export thead th { background: #1f4e78 !important; color: #ffffff !important; font-weight: 800 !important; }
    .print-export .print-day-column, .print-export tbody th { width: 20mm !important; }
    .print-export .print-light-meal-column { width: 48.5mm !important; }
    .print-export .print-aperitif-column { width: 46mm !important; }
  .print-export .print-aperitif-column { width: 46mm !important; }
    .print-export .print-main-meal-column { width: 60.6mm !important; }
    .print-export .print-day-header { width: 20mm !important; }
    .print-export .print-light-meal-header { width: 48.5mm !important; }
    .print-export .print-aperitif-header { width: 46mm !important; }
  .print-export .print-aperitif-header { width: 46mm !important; }
    .print-export .print-main-meal-header { width: 60.6mm !important; }
  }
</style>
<script>
  function fitReportToSinglePage() {
    const report = document.querySelector('.print-export');
    if (!report) return;

    let fontSize = 9.2;
    let padding = 1.35;
    let titleSize = 16;
    const maxHeight = Math.min(window.innerHeight || 720, 720);

    for (let attempt = 0; attempt < 12 && report.scrollHeight > maxHeight; attempt += 1) {
      fontSize = Math.max(7.6, fontSize - 0.15);
      padding = Math.max(0.75, padding - 0.08);
      titleSize = Math.max(13, titleSize - 0.25);
      report.style.setProperty('--print-font-size', fontSize + 'pt');
      report.style.setProperty('--print-cell-padding', padding + 'mm');
      report.style.setProperty('--print-title-size', titleSize + 'pt');
    }
  }

  window.addEventListener('load', () => {
    fitReportToSinglePage();
    window.setTimeout(() => window.print(), 350);
  });
</script>
</head>
<body>${bodyHtml}</body>
</html>`;
}

function printFromIframe(html: string): void {
  const iframe = document.createElement('iframe');

  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.append(iframe);

  const iframeWindow = iframe.contentWindow;
  const iframeDocument = iframe.contentDocument;

  if (!iframeWindow || !iframeDocument) {
    iframe.remove();
    throw new Error('No se pudo abrir la ventana de impresión');
  }

  iframeDocument.open();
  iframeDocument.write(html);
  iframeDocument.close();

  window.setTimeout(() => {
    iframeWindow.focus();
    iframeWindow.print();
    window.setTimeout(() => iframe.remove(), 1000);
  }, 250);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPlanTitle(personName: string): string {
  const normalizedName = personName.trim();
  return normalizedName
    ? `Planificador de comidas de ${normalizedName}`
    : 'Planificador de comidas';
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

interface ShoppingItemDetailProps {
  readonly category: string;
  readonly recipeNames: readonly string[];
}

function ShoppingItemDetail({ category, recipeNames }: ShoppingItemDetailProps) {
  const normalizedCategory = category.trim();

  return (
    <div className="shopping-item-detail">
      {normalizedCategory ? <small>{normalizedCategory}</small> : null}
      {recipeNames.length > 1 ? (
        <ul className="shopping-recipe-list">
          {recipeNames.map((recipeName) => (
            <li key={recipeName}>{recipeName}</li>
          ))}
        </ul>
      ) : (
        <small>{recipeNames[0] ?? ''}</small>
      )}
    </div>
  );
}

function formatShoppingQuantity(quantity: number, unit: string): string {
  if (!unit.trim()) {
    return 'cantidad no especificada';
  }

  return `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(quantity)} ${unit}`;
}

function downloadTextFile(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadBinaryFile(filename: string, content: Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function readErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string' && error.trim()) {
    return error;
  }

  return fallback;
}
