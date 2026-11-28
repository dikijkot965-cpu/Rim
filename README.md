# Императорский Мессенджер (RIM)

 > **Инженерная версия: `4.1.8-iteration.186`.** Статус выпуска, результаты CI и оставшиеся проверки указаны в актуальных release notes и CURRENT_STATUS.

RIM — существующий мессенджер на Supabase, Cloudflare Pages/Workers и модульной JavaScript-архитектуре. Этот репозиторий продолжает исходный продукт, а не заменяет его новым приложением.

## Что входит в текущую итерацию

- Изоляция текста поля ввода между разными переписками.
- Делегированная обработка меню создания групп/каналов и действий ленты, чтобы обработчики не терялись при пересоздании DOM.
- Корректное отслеживание Android `visualViewport` при открытии клавиатуры и очистка обработчиков при завершении контроллера.
- Сохранение выбранных аудиофайлов в IndexedDB до облачной синхронизации, запрос постоянного хранилища браузера и видимый статус операций.
- Регрессионные тесты для перечисленных изменений.

## E2E

- SDK `@open-e2ee/signal-protocol-sdk@14.7.0` остаётся закреплённой зависимостью.
- В этой итерации не менялись Signal Protocol, ключи, relay, E2E SQL или политика защищённых областей.
- E2E остаётся fail-closed: защищённая область не должна незаметно переходить на открытый текст.
- Успешные in-memory relay tests не являются доказательством реальной доставки между двумя производственными аккаунтами и устройствами.

## Проверки Iteration 186

- `npm run check`
- `npm run check:syntax`
- `npm run audit:html`
- `npm test` — 777/777
- `npm run test:e2e:relay` — 2/2
- `npm run build:cloudflare`
- Проверка SDK entrypoint и browser stores
- Проверка отсутствия приватного серверного кода в публичной сборке

Полные результаты и ограничения: [RELEASE_NOTES_2026-11-29_ITERATION_186.md](RELEASE_NOTES_2026-11-29_ITERATION_186.md).

## Архитектура и продолжение

- Карта модулей: [RIM_MODULE_MAP.json](RIM_MODULE_MAP.json).
- Текущий статус: [docs/CURRENT_STATUS.md](docs/CURRENT_STATUS.md).
- Передача следующей инженерной сессии: [NEXT_CHAT_HANDOFF.md](NEXT_CHAT_HANDOFF.md).
- Android/GitHub workflow: [docs/ANDROID_GITHUB_UPLOAD.md](docs/ANDROID_GITHUB_UPLOAD.md).

GitHub Actions собирает полный ZIP исходного проекта и SHA-256 checksum. Развёртывание в Cloudflare остаётся отдельным шагом; успешная сборка не равна проверке интерфейса на реальном Android-устройстве.

## Offline SDK

В репозитории сохраняется исходный tarball `vendor/open-e2ee-signal-protocol-sdk-14.7.0.tgz` с проверенной контрольной суммой. Не заменяй корневой `package-lock.json` bootstrap-lock-файлом и не добавляй `node_modules` в ZIP проекта. При сетевой ошибке локальной среды используй существующий GitHub Actions workflow `RIM E2E SDK network bootstrap`, а не бесконечные повторы npm-загрузки.
