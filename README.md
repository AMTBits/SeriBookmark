# SeriBookmark

## English

[Español](#español) · [Website](https://seribookmark.com/en/) · [Help](docs/help/SeriBookmark_Help_EN.md) · [Releases](https://github.com/AMTBits/SeriBookmark/releases) · [Issues](https://github.com/AMTBits/SeriBookmark/issues) · [Security](SECURITY.md#reporting-a-security-issue)

SeriBookmark is an installable web app by [AMTBits](https://github.com/AMTBits). Track series and miniseries, remember your last episode, filter by status or streaming service, and save premiere notes and Wikipedia links. The interface supports English and Spanish, with light and dark themes.

### Library and privacy

SeriBookmark works without an account and stores your library in your browser (IndexedDB). Each browser profile and web origin has its own library. Pages on the same origin share it. You need an internet connection to open or reload the app. If you search for an article, the app sends your query to Wikipedia.

Your library does not sync across devices. Browsers can remove site data. Use **Export JSON** regularly and keep your backups private. They include your notes and are not encrypted.

SeriBookmark exports backups in v5 format and reads versions v1 through v5.

- **Import series** adds missing titles and keeps existing entries. To move your library, import the backup on the destination device or site and check your entries.
- **Restore from JSON** replaces the entire destination library. Export your current library before restoring a backup.

### Development

Use Node.js 22.x and npm 10.x. From the project root, run

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. You can run the app without credentials or a database server.

Vite generates the home pages at `/`, `/es/` and `/en/` from one template. Only the production home pages allow indexing. If you host a variant, change the production origin in [vite.config.js](vite.config.js) so the canonical links, language alternatives, `robots.txt` and `sitemap.xml` point to your domain.

| Command | Result |
| --- | --- |
| `npm test` | Run the Node.js unit tests. |
| `npm run build` | Generate the static site in `dist/production/`. |
| `npm run preview` | Serve the production build locally. |
| `npm run build:pages-test` | Build a test site in `dist/pages-test/` with `.nojekyll` and `noindex`. |
| `npm run preview:pages-test` | Serve the test build locally. |

Serve the production files over HTTPS. Keep `sw.js` at its original path so older installations can retire their previous cache.

The app logic and styles live in [src/](src/). The [home page](index.html) opens at `/` and the [library](app/index.html) at `/app/`. Vite builds the [information page](app/information.html) from the [help documents](docs/help/), [renderer](scripts/render-help.js) and [information sections](src/information-sections.html). The icons, manifests and font are in [public/](public/).

### Browser tests

`npm ci` installs Playwright. Run `npx playwright install chromium` or point `CHROME_PATH` to a Chrome executable. Run `npm run build` first. The tests use sample data.

Each of these commands starts its own local server. The migration test saves a screenshot in the local cache. The backups command runs a subset of the integrity tests. Wikipedia responses are simulated. The Wikipedia suite uses Chrome by default and only queries the live service if you set `WIKI_LIVE=1`.

```sh
node tests/e2e/migration/acceptance.cjs
node tests/e2e/filters/acceptance.cjs
node tests/e2e/integrity/acceptance.cjs
node tests/e2e/backups/acceptance.cjs
node tests/e2e/features/acceptance.cjs
node tests/e2e/interface/acceptance.cjs
node tests/e2e/wikipedia/acceptance.cjs
```

For the remaining tests, start `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort` and run each command in another terminal. If you change the port, set `PREVIEW_URL` to the full library URL ending in `/app/`.

```sh
node tests/e2e/miniseries/acceptance.cjs
node tests/e2e/preferences/acceptance.cjs
node tests/e2e/library/acceptance.cjs
```

The library suite checks keyboard navigation and data persistence. Use `--keyboard` or `--data` to run one group, or `--benchmark` to measure search performance with 1,000 entries.

### Licenses

The app generates both translations of the policy from `BRANDING.md`.

- **Code and functional icons.** © 2026 AMTBits. The [Mozilla Public License 2.0](LICENSE) (MPL-2.0) covers the project’s own code for the app and home page, including HTML templates, CSS styles, JavaScript code, functional icons, build scripts and tests. The Exhibit A notice applies to these files.
- **Text, documentation and screenshots.** AMTBits shares the text and [official screenshots](public/images/) on the Spanish and English versions of the home page, as well as its text in the public README, security guide, [help documentation](docs/help/), About, Privacy and data, and the visual identity policy, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

  When sharing these materials, credit AMTBits, identify the SeriBookmark project, link to the license and indicate any changes made. Distribute adaptations under the same license or a compatible one.

- **Visual identity.** The SeriBookmark name, logo and installation icons are governed by [AMTBits’ visual identity policy](BRANDING.md). Their appearance in screenshots does not grant permission to use them as the identity of another product. Independent versions must be distinguishable from the official app.
- **Third-party components.** Inter retains its [SIL Open Font License 1.1](public/fonts/OFL.txt). See the [MIT notices for Vite and Rolldown](THIRD_PARTY_NOTICES.txt). Wikipedia content is subject to the separate terms listed in About. Other dependencies retain their respective licenses.

About links to the [SeriBookmark](https://github.com/AMTBits/SeriBookmark) tag `v<version>` based on `package.json`. If you publish a variant, update the source link and the Wikipedia search contact to match your project.

When distributing a build, make the corresponding source available under MPL 2.0 and explain how to obtain it in About. Copies previously distributed under MIT retain their original terms.

> This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at http://mozilla.org/MPL/2.0/.

## Español

[English](#english) · [Sitio web](https://seribookmark.com/es/) · [Ayuda](docs/help/SeriBookmark_Help_ES.md) · [Versiones](https://github.com/AMTBits/SeriBookmark/releases) · [Incidencias](https://github.com/AMTBits/SeriBookmark/issues) · [Seguridad](SECURITY.md#comunicar-una-vulnerabilidad)

SeriBookmark es una aplicación web instalable de [AMTBits](https://github.com/AMTBits) para recordar dónde ver una serie y en qué episodio la dejaste. Puedes organizar series y miniseries, filtrar por estado y plataforma, anotar estrenos y enlazar artículos de Wikipedia. La interfaz está disponible en español e inglés, con temas claro y oscuro.

### Biblioteca y privacidad

SeriBookmark funciona sin cuenta y guarda tu biblioteca en el navegador (IndexedDB). Cada perfil y cada origen web tienen su propia biblioteca. Las rutas de un mismo origen la comparten. Necesitas conexión para abrir o recargar la aplicación. Si buscas un artículo, la consulta se envía a Wikipedia.

La biblioteca no se sincroniza entre dispositivos. El navegador puede eliminar los datos del sitio. Haz copias periódicas con **Exportar JSON** y guárdalas en privado. Incluyen tus notas y no están cifradas.

SeriBookmark exporta copias en formato v5 y lee las versiones v1 a v5.

- **Importar series** añade los títulos que faltan y conserva las fichas existentes. Para trasladar tu biblioteca, importa la copia en el destino y comprueba las fichas.
- **Restaurar desde JSON** sustituye toda la biblioteca del destino. Antes de restaurar, exporta la biblioteca actual.

### Desarrollo

Utiliza Node.js 22.x y npm 10.x. Ejecuta los comandos desde la raíz del proyecto.

```sh
npm ci
npm run dev
```

Abre la dirección local que muestra Vite. La aplicación funciona sin credenciales ni configuración de un servidor de datos.

Vite genera las portadas `/`, `/es/` y `/en/` desde una plantilla común. Solo las portadas de producción permiten la indexación. Si alojas una variante, cambia el origen de producción en [vite.config.js](vite.config.js) para que los enlaces canónicos, los idiomas alternativos, `robots.txt` y `sitemap.xml` apunten a tu dominio.

| Comando | Resultado |
| --- | --- |
| `npm test` | Ejecuta las pruebas unitarias con Node.js. |
| `npm run build` | Genera el sitio estático en `dist/production/`. |
| `npm run preview` | Sirve la compilación local para revisarla. |
| `npm run build:pages-test` | Genera una variante de pruebas en `dist/pages-test/` con `.nojekyll` y `noindex`. |
| `npm run preview:pages-test` | Sirve la compilación de pruebas en local. |

Para alojar la aplicación, sirve el contenido de la compilación de producción por HTTPS. Mantén `sw.js` en la misma ruta al actualizar una instalación antigua para que pueda retirar la caché anterior.

La lógica y los estilos están en [src/](src/). La [portada](index.html) se abre en `/`. Vite genera [la biblioteca](app/index.html) en `/app/` y [la página de información](app/information.html) con los textos de [Ayuda](docs/help/), el [generador](scripts/render-help.js) y las [secciones informativas](src/information-sections.html). Los iconos, los manifiestos y la tipografía se encuentran en [public/](public/).

### Pruebas de navegador

Playwright se instala con `npm ci`. Para usar Chromium ejecuta `npx playwright install chromium`. También puedes definir `CHROME_PATH` con la ruta del ejecutable de Chrome. Los recorridos utilizan datos de ejemplo. Ejecuta primero `npm run build`.

Cada uno de estos comandos inicia su propio servidor local. La prueba de migración guarda una captura en la caché local. El comando de copias ejecuta parte de las pruebas de integridad. Las respuestas de Wikipedia se simulan. La prueba de Wikipedia usa Chrome por defecto y solo consulta el servicio real si defines `WIKI_LIVE=1`.

```sh
node tests/e2e/migration/acceptance.cjs
node tests/e2e/filters/acceptance.cjs
node tests/e2e/integrity/acceptance.cjs
node tests/e2e/backups/acceptance.cjs
node tests/e2e/features/acceptance.cjs
node tests/e2e/interface/acceptance.cjs
node tests/e2e/wikipedia/acceptance.cjs
```

Para las demás pruebas, inicia `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort` y ejecuta cada comando en otra terminal. Si cambias el puerto, asigna a `PREVIEW_URL` la dirección completa de la biblioteca terminada en `/app/`.

```sh
node tests/e2e/miniseries/acceptance.cjs
node tests/e2e/preferences/acceptance.cjs
node tests/e2e/library/acceptance.cjs
```

La prueba de biblioteca comprueba la navegación por teclado y la persistencia de datos. Usa `--keyboard` o `--data` para ejecutar un solo grupo, o `--benchmark` para medir el rendimiento de la búsqueda con 1.000 fichas.

### Licencias

La aplicación genera la política de identidad en ambos idiomas a partir de `BRANDING.md`.

- **Código e iconos funcionales.** © 2026 AMTBits. La [Mozilla Public License 2.0](LICENSE) (MPL-2.0) cubre el código propio de la aplicación y de la portada, incluidas las plantillas HTML, los estilos CSS, el código JavaScript, los iconos funcionales, los scripts de compilación y las pruebas propias. El aviso del anexo A se aplica a estos archivos.
- **Textos, documentación y capturas.** Los textos y las [capturas oficiales de la portada](public/images/) en español e inglés, así como los textos de AMTBits del README público, la guía de seguridad, la [ayuda](docs/help/), «Acerca de», «Privacidad y datos» y la política de identidad visual, se comparten bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.es).

  Al compartir estos contenidos, reconoce la autoría de AMTBits, identifica el proyecto SeriBookmark, enlaza la licencia e indica los cambios realizados. Distribuye las adaptaciones bajo la misma licencia o una compatible.

- **Identidad visual.** El nombre SeriBookmark, el logotipo y los iconos de instalación se rigen por la [política de identidad visual](BRANDING.md#español) de AMTBits. Su aparición en las capturas no concede permiso para utilizarlos como identidad de otro producto. Las versiones independientes deben distinguirse de la oficial.
- **Componentes de terceros.** Inter conserva su [licencia SIL Open Font License 1.1](public/fonts/OFL.txt). Consulta los [avisos MIT de Vite y Rolldown](THIRD_PARTY_NOTICES.txt). Los textos y fragmentos de Wikipedia se rigen por sus propias condiciones, indicadas en «Acerca de». Las demás dependencias conservan sus propias licencias.

La versión de `package.json` determina el enlace de «Acerca de» a la etiqueta `v<versión>` de [SeriBookmark](https://github.com/AMTBits/SeriBookmark). Si publicas una variante, adapta ese enlace y la dirección de contacto del buscador a tu proyecto.

Si distribuyes una compilación, facilita el código fuente correspondiente bajo MPL 2.0 e indica cómo obtenerlo en «Acerca de». Las copias anteriores distribuidas bajo MIT conservan las condiciones de esa licencia.

> This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at http://mozilla.org/MPL/2.0/.
