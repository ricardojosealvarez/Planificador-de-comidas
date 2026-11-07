# Continuidad de Codex: Planificador de comidas

## 1. Identificación

- Repositorio: https://github.com/ricardojosealvarez/Planificador-de-comidas
- Rama de referencia: `main`.
- Commit de referencia: `6795aba27d940fbac290f1701d2cfdcc64dbdacd`.
- Fecha del diagnóstico: 7 de noviembre de 2026.
- El usuario informó de que había comprobado externamente la coincidencia del commit local y el remoto. La auditoría local anterior no pudo consultar GitHub por un fallo de conexión; no se ha repetido esa comprobación en esta fase.

Este documento describe el estado del commit indicado. Comprueba Git, el código y las instrucciones vigentes antes de utilizarlo en una sesión posterior.

## 2. Objetivo y funcionalidades

La aplicación permite organizar comidas semanales, mantener recetas e ingredientes, guardar planes y plantillas por persona, generar propuestas y listas de compra, e importar o exportar datos. La interfaz incluye arrastrar recetas, exportar el plan y preparar una vista para impresión o PDF. Fuentes: `src/App.tsx`, `src/domain/planner.ts`, `src/domain/autoPlanner.ts` y `src/printLayout.ts`.

## 3. Arquitectura y tecnologías

- `src/App.tsx` implementa la interfaz React; `src/domain/` contiene la planificación y `src/data/` el catálogo, CSV y persistencia.
- La aplicación web usa React 19, TypeScript y Vite. Tauri 2 añade una aplicación de escritorio con Rust, apertura de enlaces y SQLite; sus comandos y migraciones están en `src-tauri/src/lib.rs`.
- `src/integrations/` contiene implementaciones de Google Identity y Google Sheets. Su conexión con la interfaz actual se trata en el apartado 11.
- `package.json` y `package-lock.json` fijan el entorno npm; `src-tauri/Cargo.toml` y `src-tauri/Cargo.lock`, el entorno Rust. El CI utiliza Node 22 y Rust estable.
- `src/**/*.test.ts` contiene pruebas con Vitest; `e2e/` usa Playwright. `docs/actualizaciones.md` describe el contrato de actualización Windows; también existe un manual de usuario en `docs/`.

## 4. Estado actual del desarrollo

En el commit de referencia existen una aplicación web y una de escritorio Tauri. La persistencia efectiva depende del entorno de ejecución: `localStorage` en web y SQLite en Tauri (`src/data/localStore.ts`). Los flujos de GitHub Actions contemplan publicación web e instaladores Windows, no una compilación de escritorio macOS.

El estado de funcionamiento en un Mac, la distribución para macOS y el resultado actual de las pruebas son **desconocidos**. La fase de documentación no ejecutó la aplicación, pruebas ni compilaciones.

## 5. Decisiones técnicas y antecedentes

Los siguientes antecedentes proceden de archivos y commits, no de conversaciones históricas recuperadas:

- `6131f6f` incorporó carga de catálogo desde Google Sheets; `d456e34` cambió el tratamiento de la ausencia de sus URL. La conexión de estas funciones con la interfaz actual debe evaluarse con el código actual.
- `dad87ce` incorporó soporte de escritorio Windows y `ccb3263` configuró rutas relativas para sus recursos.
- `826cc08` añadió versión visible y exportación XLSX; `0303e79` incorporó un manual recuperado; `b1192c0` añadió arrastrar y soltar recetas.
- `6795aba` incorporó cambios de conservación de datos y disposición vertical semanal. `docs/actualizaciones.md` establece el contrato de identidad, migraciones y conservación aplicable a actualizaciones publicadas.

## 6. Incidencias y soluciones documentadas

- El commit `ccb3263` cambió `vite.config.ts` y el flujo Windows para permitir `VITE_BASE=./` en los instaladores. Su mensaje identifica la incidencia como un problema de rutas de recursos de escritorio; no se ha comprobado su efecto en macOS.
- El commit `d456e34` documenta mediante su mensaje y cambio en `src/data/catalog.ts` el fallo previsto cuando faltan las URL de un catálogo privado.
- `docs/actualizaciones.md` y `src/data/desktopUpgrade.test.ts` recogen medidas para conservar identidad y datos al actualizar. La existencia de pruebas no acredita que se hayan ejecutado o superado en esta auditoría.

## 7. Decisiones descartadas o cambios revertidos

No se han recuperado conversaciones específicas anteriores que expliquen alternativas descartadas. En las referencias Git locales examinadas no se identificaron commits de reversión explícitos. Esto no demuestra que no existieran decisiones descartadas, reversiones no etiquetadas o referencias ausentes.

## 8. Tareas pendientes verificables

1. Comprobar el estado actual del remoto y del árbol de trabajo antes de intervenir.
2. Preparar el Mac y comprobar compilación, ejecución y pruebas en un entorno aislado con datos sintéticos.
3. Revisar las pruebas E2E: `e2e/meal-planner.spec.ts` espera una conexión Google que no aparece conectada a `src/App.tsx` en el código revisado. La divergencia es estática; su resultado al ejecutar la prueba no se ha comprobado.
4. Identificar las ubicaciones reales de datos en origen y destino y acordar una copia y restauración seguras antes de trasladarlos.
5. Verificar si las integraciones de Sheets deben volver a conectarse o si permanecen como código no utilizado por la interfaz.
6. Si se pretende distribuir la aplicación, decidir el procedimiento de firma y notarización de macOS.

## 9. Persistencia y conservación de datos

### Escritorio

`src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs` y `src/data/localStore.ts` identifican la base como `sqlite:meal-planner.db` y registran las migraciones 1 y 2. La primera crea recetas, ingredientes y planes semanales; la segunda, plantillas. Según `docs/actualizaciones.md`, las migraciones publicadas son inmutables y los cambios futuros deben usar números nuevos. Conserva también el identificador de aplicación y el nombre de la base; cambiar cualquiera puede hacer que se abra otra ubicación.

El documento de actualización sitúa la base Windows bajo `%APPDATA%` y el identificador de la aplicación. El [plugin SQL de Tauri](https://v2.tauri.app/plugin/sql/) documenta que una ruta SQLite relativa se resuelve bajo el directorio de configuración de la aplicación (`AppConfig`). La ruta efectiva depende del sistema, usuario, identificador y versión de Tauri: **compruébala en cada equipo antes de cualquier traslado**. No se ha verificado una ruta real en macOS ni la existencia de la base del usuario.

### Web

`src/data/localStore.ts` guarda el catálogo, planes por semana y plantillas en `localStorage`, asociado al origen y al perfil del navegador. Es un almacén independiente de SQLite y no se traslada con Git ni por copiar automáticamente la base de escritorio. Una lectura inválida de plantillas produce un error en lugar de reemplazarlas por una lista vacía.

### Reglas y límites

- El catálogo de ejemplo se carga cuando no hay recetas; la importación CSV añade IDs nuevos y conserva los registros existentes. La identidad de un ingrediente importado se compara por receta e ingrediente (`src/data/catalog.ts`).
- Guardar un plan actualiza el plan de su semana y la plantilla de su ID. Esos guardados y las operaciones de eliminación sí pueden modificar datos existentes.
- `saveCatalog` en escritorio borra y vuelve a insertar recetas e ingredientes; en la implementación revisada no aparece una transacción explícita que agrupe esas operaciones. No presupongas conservación ante interrupciones o errores a mitad del guardado.
- La exportación CSV del catálogo y la exportación de planes no constituyen por sí solas una copia íntegra demostrada de SQLite, plantillas y metadatos.

### Traslado futuro sujeto a autorización

Antes de trasladar datos, identifica las fuentes realmente utilizadas: base de escritorio y posibles datos web en cada perfil y origen. Con la aplicación cerrada, prepara una copia coherente de SQLite mediante un procedimiento adecuado a su estado, incluyendo los archivos auxiliares que puedan ser necesarios; conserva un respaldo independiente y verifica integridad y recuperación. No supongas que copiar únicamente el archivo principal mientras la aplicación está abierta sea suficiente.

En el destino, comprueba primero la ubicación efectiva, evita sobrescribir datos existentes y restaura solo una copia autorizada. Verifica integridad, versión de esquema, recetas, ingredientes, planes y todas las plantillas, y conserva el origen hasta validar la recuperación. No se han abierto, copiado ni modificado datos reales en esta fase.

## 10. Dependencias e instrucciones para macOS

Las siguientes acciones son para una fase posterior autorizada. No se han ejecutado en el Mac:

1. Instala Node.js 22 con npm, como referencia del CI, y Rust estable mediante las instrucciones oficiales de [Tauri](https://v2.tauri.app/start/prerequisites/). Para escritorio macOS, instala también las herramientas de línea de comandos de Xcode (`xcode-select --install`). Revisa requisitos vigentes y arquitectura del Mac.
2. En el clon, instala las dependencias fijadas con `npm clean-install`. Para evitar tocar datos reales, usa una cuenta de sistema y un perfil de navegador de pruebas separados; confirma que no contienen datos de la aplicación antes de iniciar Tauri.
3. Ejecuta `npm run dev` para desarrollo web o `npm run local` para desarrollo de escritorio. Tauri puede crear datos al arrancar, por lo que el aislamiento debe estar confirmado antes de ejecutarlo.
4. Usa `npm run build` para compilar la web y `npm run build:desktop` para compilar el escritorio. Comprueba los recursos y apertura de archivos en el resultado de macOS; el ajuste `VITE_BASE` usado por CI Windows puede requerir evaluación específica.
5. Ejecuta `npm run lint`, `npm run format` y `npm test`; para E2E, instala el navegador de Playwright requerido y ejecuta `npm run test:e2e` en el entorno de pruebas. La configuración está en `playwright.config.ts`; investiga primero la divergencia E2E indicada en el apartado 8.
6. Con datos sintéticos, crea recetas, ingredientes y varias plantillas; cierra y reabre, comprueba persistencia, importación incremental, exportación e impresión. Después, solo con autorización, valida la restauración de una copia real según el apartado 9.

La ejecución local, la compilación y la distribución son etapas distintas. Para distribuir aplicaciones macOS, revisa la [guía de firma y notarización de Tauri](https://v2.tauri.app/distribute/sign/macos/). No hay evidencia de que la aplicación haya sido compilada, firmada o probada en el Mac.

## 11. Integraciones y configuraciones externas

`src/config.ts` declara `VITE_RECIPES_CSV_URL`, `VITE_INGREDIENTS_CSV_URL`, `VITE_GOOGLE_CLIENT_ID` y `VITE_GOOGLE_API_KEY`; los flujos de Actions también las referencian. `VITE_BASE` controla la base de recursos de Vite. No incluyas valores sensibles en documentación, commits ni logs: las variables `VITE_` utilizadas por el frontend pueden incorporarse al código distribuido y no son un almacén de secretos.

`src/integrations/googleAuth.ts`, `src/integrations/googleSheetsPlans.ts` y `src/data/catalog.ts` contienen código para autorización y Sheets. **En la revisión estática del commit de referencia no se encontraron importaciones de esas funciones ni de `src/config.ts` desde la interfaz actual**: no se debe presentar la sincronización de Sheets como funcionalidad activa verificada. Confirma el flujo antes de configurarlo o depender de él. La interfaz sí contiene una acción para abrir Google Keep y copiar la lista de compra (`src/App.tsx`).

`.env.production` está versionado en el repositorio público y contiene configuración de fuentes; revisa su exposición y los permisos de los recursos por separado. Los archivos `.env` y `.env.local` están ignorados. Los valores y permisos efectivos de GitHub Actions y Google no se comprobaron.

## 12. Riesgos específicos de migración

- La base SQLite y el almacenamiento del navegador no están en Git. Cambiar de sistema, usuario o identidad puede conducir a un almacén vacío.
- La documentación de actualización y los instaladores actuales se centran en Windows. En macOS quedan sin verificar compilación nativa, ubicación de datos, impresión y apertura de archivos.
- `node_modules`, `dist`, cachés y resultados de compilación están ignorados; deben regenerarse en el destino, sin copiar binarios de Windows.
- La prueba E2E parece corresponder a una interfaz anterior y podría no representar el flujo actual; no se ejecutó.
- El código de guardado de catálogo reescribe filas y no muestra una transacción explícita. Protege los datos con copias verificadas antes de experimentar.

## 13. Instrucciones para una nueva sesión de Codex

Lee este documento junto con `docs/actualizaciones.md`, `package.json`, `src/data/localStore.ts` y `src-tauri/src/lib.rs`; verifica el estado real antes de actuar. Respeta instrucciones explícitas vigentes, cambios ajenos, secretos y datos. No ejecutes operaciones destructivas, restauraciones ni migraciones sobre datos reales sin autorización y respaldo comprobado.

No existe `AGENTS.md` dentro del proyecto en el estado auditado. Las instrucciones globales de la sesión de origen exigen, entre otras cosas, respetar el estado Git, las convenciones y los datos, y no publicar secretos. **Propuesta para un futuro `AGENTS.md`, solo si se solicita:** resumir el contrato de persistencia y migraciones, la necesidad de aislar datos sintéticos y las comprobaciones del proyecto; revisar entonces las instrucciones globales vigentes. Este documento no crea ni sustituye ese archivo.

## 14. Limitaciones de la recuperación histórica

Se consultaron el listado disponible de conversaciones recientes y archivadas de Codex y los archivos locales accesibles de sesiones activas y archivadas, buscando referencias al proyecto, su ruta, el nombre de la aplicación y la base. Solo se identificó la conversación de esta auditoría como sesión del proyecto; otras coincidencias de texto no acreditaron conversaciones específicas. No se recuperaron conversaciones anteriores del desarrollo ni se puede asegurar que el historial accesible sea exhaustivo.

Los antecedentes indicados proceden del código, documentación y referencias Git locales examinadas; no se atribuyen a conversaciones no recuperadas. Se desconocen las razones de decisiones que no figuran en esas fuentes, el estado de servicios externos y el contenido o existencia de datos reales.
