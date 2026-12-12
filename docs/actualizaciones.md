# Actualizaciones y conservación de datos

## macOS

Cierra la aplicación y abre el nuevo `.dmg`. Arrastra **Planificador de comidas**
a la misma carpeta que usaste en la [instalación](macos.md), `/Applications` o
`~/Applications`, y elige **Reemplazar**. Vuelve a abrir la aplicación con la
misma cuenta de macOS.

La base de datos se guarda fuera de la aplicación, en
`~/Library/Application Support/com.ricardo.planificadorcomidas/meal-planner.db`.
Conserva esa carpeta al actualizar. Sustituir la aplicación no importa los datos
de Windows ni los de la versión web.

## Windows

La aplicación de Windows guarda recetas, ingredientes, planes y perfiles (plantillas
por persona) en `%APPDATA%\com.ricardo.planificadorcomidas\meal-planner.db`, fuera
de la carpeta del programa. Una actualización debe abrir esa misma base de datos.

Para actualizar, cierra la aplicación y ejecuta el nuevo MSI o EXE sobre la
instalación existente, con la misma cuenta de Windows. Si el instalador ofrece
eliminar los datos de la aplicación, deja esa opción desmarcada.

## Contrato de las versiones publicadas

- La versión del instalador y la que muestra la aplicación se obtienen de
  `package.json`. Al publicar una versión, incrementa su versión y actualiza el
  lockfile.
- Conserva el identificador `com.ricardo.planificadorcomidas`, el nombre de base
  `sqlite:meal-planner.db`, el nombre del producto y el modo NSIS `currentUser`.
- El código MSI `214fb332-ff67-5661-8ef8-83922ed48190` conserva el valor que Tauri
  generaba para este producto en Windows x64. No debe cambiar entre versiones.
- Las migraciones publicadas 1 y 2 son inmutables. Los cambios de esquema se añaden
  con números nuevos y deben conservar las filas existentes.
- El catálogo de ejemplo solo se carga si no hay recetas. Las plantillas web que
  no se puedan leer se conservan y se muestra un error, sin sustituirlas por una
  lista vacía.
- La importación de CSV es incremental. Conserva las recetas e ingredientes
  actuales y añade únicamente IDs nuevos. Una receta existente nunca se actualiza
  desde el CSV; un ingrediente se considera existente por `recipeId + ingredientId`.
- La exportación PDF permite elegir el formato horizontal original o un formato
  vertical que agrupa desayuno, media mañana y merienda antes de la tabla de
  almuerzos y cenas.

`npm test` comprueba la identidad persistente, las migraciones publicadas y la
reapertura de una base SQLite temporal con recetas, ingredientes y dos perfiles.
También verifica la conservación de los datos web ante errores de lectura.
Estas pruebas no sustituyen la comprobación del instalador en Windows.
El flujo de macOS comprueba también el DMG, la firma de la aplicación y las
arquitecturas del ejecutable.

Antes de distribuir un cambio del instalador, comprueba en un usuario de pruebas
que instalar la nueva versión sobre la anterior conserva el catálogo, los
ingredientes y todas las plantillas por persona.

Referencias: [configuración de Tauri](https://v2.tauri.app/reference/config/),
[instaladores de Windows](https://v2.tauri.app/distribute/windows-installer/) y
[almacenamiento SQL](https://v2.tauri.app/plugin/sql/).
