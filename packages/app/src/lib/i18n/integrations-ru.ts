// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { SettingsMessages } from './settings-en'

/** The integrations page's strings, in Russian: mounted as `integrations` in `settings-ru.ts`. */
export const integrationsRu: SettingsMessages['integrations'] = {
	title: 'Интеграции',
	intro: 'Все необязательны. Каждая выключена, пока вы её не настроите.',
	none: 'Пока нет',
	howToSetUp: 'Как настроить',
	needsToken: 'Нужен токен устройства',
	quickAction: 'Быстрое действие на Mac',
	quickActionAvailable: 'Доступно',
	quickActionText: 'Выделите текст в любом приложении на Mac и нажмите сочетание клавиш.',
}
