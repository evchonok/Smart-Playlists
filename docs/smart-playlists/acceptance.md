# Матрица приёмки Smart Playlists

| Требование | Файлы реализации | Проверка |
|---|---|---|
| Создание, открытие, редактирование и удаление. Отдельная иконка и навигация | `app/pages/smart-playlists/[[id]].vue`, `app/components/navigation/SmartPlaylistNavigation.vue`, `app/components/smartPlaylist/SmartPlaylistCreator.vue`, `SmartPlaylistEditor.vue` | Vitest для CRUD и боковой панели. Playwright для полного пользовательского цикла |
| Метаданные и операторы. Вложенные AND/OR/NOT, изменение порядка | `app/utils/smartPlaylist`, `app/components/smartPlaylist/RuleBuilder.vue`, `RuleCondition.vue` | Unit-тесты движка, пять сценариев в Playwright, смена AND/OR и перетаскивание правил |
| Предпросмотр, количество, пустой результат и недоступные поля | `app/components/smartPlaylist/SmartPlaylistEditor.vue`, страница Smart Playlists | Движок проверяет неизвестность и пустой результат. Playwright проверяет предпросмотр, число и пустой результат |
| Сортировка, перемешивание и лимит | `app/utils/smartPlaylist/index.ts`, `app/components/smartPlaylist/SmartPlaylistEditor.vue` | Unit-тесты порядка вычисления, лимита, контролируемой случайности и пропущенных ключей |
| Каталог, пагинация и перенос ошибок | `app/composables/useSmartPlaylistCatalog`, `app/composables/useSmartPlaylist/index.ts` | Моки страниц, повторов, отмены и переключения источника. На Navidrome проверены обе цепочки endpoint |
| Изоляция, восстановление, автообновление и ручное обновление | `app/composables/useSmartPlaylist` | Unit-тесты восстановления, разных сессий, ручного снимка, конкурирующих запросов и сетевого сбоя. Playwright проверяет перезагрузку |
| JSON-импорт и экспорт | `app/composables/useSmartPlaylist/storage.ts`, страница Smart Playlists | Unit-тесты границ, атомарности, коллизий, очистки полей. Playwright проверяет скачивание и импорт файла |
| Плеер, очередь, перетаскивание и обычные плейлисты | страница Smart Playlists, `app/composables/useDragAndDrop`, `app/components/navigation` | Unit-тесты идентификатора перетаскивания и передачи треков. Playwright проверяет аудиозапрос, очередь и обычный плейлист |
| Серверная синхронизация динамических правил | общий Subsonic API, JSON-перенос | Общий API передаёт набор ID. На Navidrome проверен доступ на чтение к результату серверного правила `.nsp`. Собственный API записи требует отдельного адаптера |

Доступность отдельных критериев зависит от сервера. [Отчёт по полям](catalog.md) содержит реальные ответы Navidrome 0.65.0. [Инструкция браузерной проверки](browser-tests.md) описывает изолированный сервер и команды прогона.

## Результат проверки

- Vitest: 228 файлов, 6275 тестов прошли; покрытие строк 98,15 %, ветвей 87,96 %.
- Production-сборка Nuxt завершилась успешно. Проверка типов при сборке прошла.
- ESLint для изменённых файлов и Stylelint прошли. Общий ESLint выявляет только существующие в исходном Windows checkout окончания строк CRLF; массовое форматирование исходного проекта не включено в это изменение.
- Playwright в Edge: оба сценария прошли на выделенном Navidrome 0.65.0. Проверены пять примеров, пользовательский цикл, запрос аудиопотока и отсутствие ошибок консоли.
- В браузерном тесте передачи плейлиста в очередь используются явные события `dragstart`, `dragover`, `drop` с одним `DataTransfer`; Playwright `dragTo` для ссылки боковой панели не отправлял эти события. Отдельный тест проверяет атрибут `draggable` ссылки.

Все 14 задач OpenSpec выполнены. [Основная спецификация](../../openspec/specs/smart-playlists/spec.md) синхронизирована, [изменение](../../openspec/changes/archive/2026-12-13-smart-playlists) архивировано после приёмки.
