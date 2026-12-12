# Planificador de comidas para macOS

## Instalación

El instalador universal funciona en Mac con Apple Silicon o Intel a partir de
macOS 12.3. Para usar la aplicación basta con el archivo `.dmg`.

1. Abre el archivo `.dmg` con un doble clic.
2. Arrastra **Planificador de comidas** a la carpeta **Aplicaciones**.
3. Expulsa la imagen de disco desde Finder y abre la aplicación desde **Aplicaciones**.

Para instalarla solo en tu cuenta, arrástrala a `~/Applications` dentro de tu
carpeta personal. Puedes abrir esa carpeta desde Finder con **⇧⌘G**.

La compilación predeterminada tiene firma local (ad hoc). Si descargas el
instalador de Internet, macOS puede bloquear su apertura. Para distribuirlo
como aplicación verificada por Apple se necesita una firma **Developer ID
Application** y la [notarización de Apple](https://v2.tauri.app/distribute/sign/macos/).

La primera vez que exportes un menú o el catálogo, macOS puede pedirte permiso
para guardar archivos en **Descargas**. Para conservar recetas, planes y perfiles
al instalar una nueva versión, consulta la [guía de actualización](actualizaciones.md#macos).

## Generar el instalador

Usa un Mac con las herramientas de línea de comandos de Xcode, Node.js 22 con npm
y Rust estable con rustup. En la raíz del proyecto, ejecuta lo siguiente.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm ci
npm run build:macos
```

Tauri genera ambos archivos en `src-tauri/target/universal-apple-darwin/release/bundle/`.

- `dmg/` contiene el instalador.
- `macos/` contiene la aplicación `.app`.

En GitHub Actions, el flujo **Build macOS desktop app** genera y verifica el
instalador. El artefacto `planificador-comidas-macos-universal` contiene el DMG.
Si lo descargas desde Actions, descomprime el ZIP antes de abrirlo.
