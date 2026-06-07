# Extension starter - Sentinel

A ready-to-copy **Kubek extension**. Sentinel is example: notifications and live stats, uses **every** extension capability the panel exposes

_Готовое к копированию **расширение Kubek**. Sentinel - пример расширения: уведомленияя и live-статистика, задействует **все** возможности расширений_

---

## English

### What an extension is

An **extension** adds _panel behaviour_ - backend logic, UI contributions, permissions, event
handlers, HTTP routes, scheduled tasks - without forking Kubek. Its code runs inside the panel's
process. Extensions are a **separate subsystem from blueprints**: an extension never describes a
server type.

### Layout

```
kubek-extension.json   manifest
backend/index.ts       backend half - Bun loads the TypeScript directly; exports activate/deactivate
frontend/index.ts      frontend half - exports a KubekFrontendModule (a component dictionary)
build.ts               transpiles frontend/index.ts → frontend/dist via Bun.build
locales/               i18n strings (en.json / ru.json) referenced by manifest keys
tsconfig.json          types only; the build uses Bun, not tsc
icon.png               icon shown on the Extensions page (must be a .png)
```

### Build & install

```sh
bun install
bun run build        # produces frontend/dist/index.js
```

Then zip the folder as `<name>.kubekext` and install it from the panel's **Extensions** page.
Confirm the requested capabilities on the consent screen, then enable it. A backend-only extension
(no `frontend/`) skips the build step entirely; the panel can also build `frontend/index.ts` on
install.

`build.ts` marks `react`, `react-dom` and `@kubekpanel/extension-sdk` as **externals** - at runtime
they come from the host (`window.Kubek`) via an import map, so the bundle stays tiny and shares the
panel's React.

### Permissions: `requires` vs `declares`

- **`permissions.requires`** - capabilities your code needs (e.g. `events:server`, `servers:control`,
  `http:outbound`, `storage`, `settings`, `commands`, `tasks`). Shown on the consent screen at
  install; the backend enforces them.
- **`permissions.declares`** - _new_ permission rights your extension introduces (e.g.
  `ext.sentinel.configure`). Admins can then grant these to users and gate your UI/routes by them.

### What Sentinel demonstrates

| Surface          | Used here                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Events           | server lifecycle, logs, players, tasks, backups, auth, files                                                                   |
| Servers API      | read status + run control actions                                                                                              |
| HTTP             | inbound routes (`http:routes`) + outbound webhooks (`http:outbound`)                                                           |
| Storage          | cross-server KV stats                                                                                                          |
| Settings         | typed `settingsSchema` incl. a `secret` field and `select`/`multiselect`                                                       |
| Commands & tasks | registered commands and scheduled work                                                                                         |
| Frontend slots   | `sidebar`, `dashboard.header`, `server.console.actions`, `settings.footer`, a server tab, a dashboard widget, a settings panel |

### The host runtime (`window.Kubek`)

The frontend half receives React, the UI kit, icons, the query client, hooks, i18n and navigation
from the host at runtime. Import their **types** from `@kubekpanel/extension-sdk`; the
implementations are injected by the panel - never bundle your own React.

### Types

```sh
npm i -D @kubekpanel/extension-sdk
```

---

## Русский

### Что такое расширение

**Расширение** добавляет _поведение панели_ - backend-логику, вклад в UI, права, обработчики
событий, HTTP-роуты, плановые задачи - без форка Kubek. Его код исполняется в процессе панели.
Расширения - **отдельная подсистема от blueprint'ов**: расширение никогда не описывает тип сервера.

### Структура

```
kubek-extension.json   манифест
backend/index.ts       backend-половина - Bun грузит TS напрямую; экспортирует activate/deactivate
frontend/index.ts      frontend-половина - экспортирует KubekFrontendModule (словарь компонентов)
build.ts               собирает frontend/index.ts → frontend/dist через Bun.build
locales/               строки i18n (en.json / ru.json), на которые ссылаются ключи манифеста
tsconfig.json          только типы; сборка идёт через Bun, не tsc
icon.png               иконка на странице «Расширения» (только .png)
```

### Сборка и установка

```sh
bun install
bun run build        # создаёт frontend/dist/index.js
```

Затем упакуйте папку в `<name>.kubekext` и установите на странице **Расширения**. Подтвердите
запрошенные доступы на экране согласия и включите. Чисто-фоновое расширение (без `frontend/`)
шаг сборки пропускает; панель также умеет собрать `frontend/index.ts` при установке.

`build.ts` помечает `react`, `react-dom` и `@kubekpanel/extension-sdk` как **externals** - в
рантайме они берутся из host (`window.Kubek`) через import map, поэтому бандл маленький и React не
дублируется.

### Права: `requires` и `declares`

- **`permissions.requires`** - доступны, нужные вашему коду (`events:server`, `servers:control`,
  `http:outbound`, `storage`, `settings`, `commands`, `tasks`…). Показываются на экране согласия при
  установке; backend их проверяет.
- **`permissions.declares`** - _новые_ права, которые вводит ваше расширение (например
  `ext.sentinel.configure`). Админы выдают их пользователям, а вы гейтите по ним свой UI/роуты.

### Что показывает Sentinel

| Поверхность      | Здесь задействовано                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| События          | жизненный цикл сервера, логи, игроки, задачи, бэкапы, auth, файлы                                                             |
| Servers API      | чтение статуса + управляющие действия                                                                                         |
| HTTP             | входящие роуты (`http:routes`) + исходящие вебхуки (`http:outbound`)                                                          |
| Storage          | KV-статистика по всем серверам                                                                                                |
| Settings         | типизированная `settingsSchema`, включая `secret`-поле и `select`/`multiselect`                                               |
| Команды и задачи | зарегистрированные команды и плановая работа                                                                                  |
| Frontend-слоты   | `sidebar`, `dashboard.header`, `server.console.actions`, `settings.footer`, вкладка сервера, виджет дашборда, панель настроек |

### Host-рантайм (`window.Kubek`)

Frontend-часть получает React, UI-кит, иконки, query-клиент, хуки, i18n и навигацию из host в
рантайме. Импортируйте их **типы** из `@kubekpanel/extension-sdk`; реализации внедряет панель -
никогда не бандлите собственный React.

### Типы

```sh
npm i -D @kubekpanel/extension-sdk
```
